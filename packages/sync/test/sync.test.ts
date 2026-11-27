import { ProblemFactory, Results } from "@kerpa/backend";
import { describe, expect, it } from "vite-plus/test";

import {
  AckWindow,
  BackoffPolicy,
  MemoryOutboxStore,
  OutboxAppender,
  OutboxArchiver,
  RescueSweep,
  SyncCell,
  SyncFeed,
  type ArchiveSink,
  type SyncCellStorage,
  type SyncTransport,
} from "../src/index.ts";

class MemoryCellStorage implements SyncCellStorage {
  readonly #data = new Map<string, unknown>();
  alarmAt: number | null = null;

  async get<T>(key: string): Promise<T | undefined> {
    return this.#data.get(key) as T | undefined;
  }
  async put(key: string, value: unknown): Promise<void> {
    this.#data.set(key, value);
  }
  async delete(key: string): Promise<void> {
    this.#data.delete(key);
  }
  async setAlarm(scheduledTime: number): Promise<void> {
    this.alarmAt = scheduledTime;
  }
  async deleteAlarm(): Promise<void> {
    this.alarmAt = null;
  }
}

describe("OutboxAppender & AckWindow", () => {
  it("builds deterministic outbox records and statements", () => {
    const stmt = OutboxAppender.toStatement("INSERT INTO outbox VALUES (?,?,?,?,?,?,?)", {
      id: "evt_1",
      scope: "tenant_a",
      entityType: "invoice",
      entityId: "inv_1",
      op: "insert",
      data: { amount: 100 },
      createdAt: 1000,
    });

    expect(typeof stmt === "object" ? stmt.args : undefined).toEqual([
      "evt_1",
      "tenant_a",
      "invoice",
      "inv_1",
      "insert",
      '{"amount":100}',
      1000,
    ]);
  });

  it("validates ack windows and rejects out-of-range or zero-progress acks", () => {
    expect(AckWindow.validate({ fromSeq: 2, lastSeq: 5 }, 5).ok).toBe(true);
    expect(AckWindow.validate({ fromSeq: 2, lastSeq: 5 }, 3)).toEqual(
      Results.ok({ ackedSeq: 3, partial: true }),
    );
    expect(AckWindow.validate({ fromSeq: 2, lastSeq: 5 }, 2).ok).toBe(false);
    expect(AckWindow.validate({ fromSeq: 2, lastSeq: 5 }, 6).ok).toBe(false);
  });
});

describe("MemoryOutboxStore cursor safety", () => {
  it("rejects future acknowledgments without suppressing later events", async () => {
    const store = new MemoryOutboxStore();
    const first = store.append({
      scope: "s1",
      entityType: "item",
      entityId: "1",
      op: "insert",
      data: {},
    });

    expect((await store.ack("s1", "primary", 999)).ok).toBe(false);
    expect((await new SyncFeed(store).ack({ scope: "s1", lastSeq: 999 })).ok).toBe(false);
    const status = await store.status("s1", "primary");
    expect(status.ok && status.value.lastSeq).toBe(0);

    store.append({ scope: "s1", entityType: "item", entityId: "2", op: "insert", data: {} });
    const page = await store.readPage("s1", "primary", 10);
    expect(page.ok && page.value.events.map((event) => event.id)).toEqual([
      first.id,
      expect.any(String),
    ]);
  });

  it("keeps cursor keys distinct when scope and peer contain separators", async () => {
    const store = new MemoryOutboxStore();
    const first = store.append({
      scope: "a:b",
      entityType: "item",
      entityId: "1",
      op: "insert",
      data: {},
    });
    const second = store.append({
      scope: "a",
      entityType: "item",
      entityId: "2",
      op: "insert",
      data: {},
    });

    await store.ack("a:b", "c", first.seq);
    await store.ack("a", "b:c", second.seq);

    const firstStatus = await store.status("a:b", "c");
    const secondStatus = await store.status("a", "b:c");
    expect(firstStatus.ok && firstStatus.value.lastSeq).toBe(first.seq);
    expect(secondStatus.ok && secondStatus.value.lastSeq).toBe(second.seq);
  });

  it("reports only peers that have cursor state in backlog", async () => {
    const store = new MemoryOutboxStore();
    store.append({ scope: "s1", entityType: "item", entityId: "1", op: "insert", data: {} });
    await store.fail("s1", "edge", "SERVICE_UNAVAILABLE: Offline");

    const backlog = await store.backlog();
    expect(backlog.ok && backlog.value).toEqual([
      { scope: "s1", peer: "edge", backlog: 1, lastError: "SERVICE_UNAVAILABLE: Offline" },
    ]);
  });
});

describe("SyncCell, RescueSweep & OutboxArchiver", () => {
  it("delivers pages, handles partial acks, and resets failures", async () => {
    const store = new MemoryOutboxStore();
    store.append({ scope: "s1", entityType: "item", entityId: "1", op: "insert", data: { n: 1 } });
    store.append({ scope: "s1", entityType: "item", entityId: "2", op: "insert", data: { n: 2 } });

    let calls = 0;
    const transport: SyncTransport = {
      async send({ events }) {
        calls += 1;
        // First call partially acks only the first event.
        if (calls === 1) return Results.ok({ ackedSeq: events[0]!.seq });
        return Results.ok({ ackedSeq: events[events.length - 1]!.seq });
      },
    };

    const storage = new MemoryCellStorage();
    const feed = new SyncFeed(store);
    const cell = new SyncCell({ id: { name: "s1" } }, storage, feed, transport, {
      continueDelayMs: 500,
      now: () => 10_000,
    });

    await cell.arm();
    expect(storage.alarmAt).toBe(10_000);

    // First alarm: partial ack -> schedules continuation alarm at 10_500.
    await cell.alarm();
    expect(storage.alarmAt).toBe(10_500);

    const midStatus = await cell.status();
    expect(midStatus.ok && midStatus.value.backlog).toBe(1);

    // Second alarm: drains remaining event.
    storage.alarmAt = null;
    await cell.alarm();
    expect(storage.alarmAt).toBeNull();

    const finalStatus = await cell.status();
    expect(finalStatus.ok && finalStatus.value.backlog).toBe(0);
  });

  it("uses one explicit non-default peer for delivery and status", async () => {
    const store = new MemoryOutboxStore();
    const event = store.append({
      scope: "s1",
      entityType: "item",
      entityId: "1",
      op: "insert",
      data: {},
    });
    const sentPeers: string[] = [];
    const transport: SyncTransport = {
      async send({ peer, events }) {
        sentPeers.push(peer);
        return Results.ok({ ackedSeq: events[events.length - 1]!.seq });
      },
    };
    const cell = new SyncCell(
      { id: { name: "s1" } },
      new MemoryCellStorage(),
      new SyncFeed(store, "edge"),
      transport,
      { peer: "edge" },
    );

    await cell.alarm();
    expect(sentPeers).toEqual(["edge"]);

    const edgeStatus = await cell.status();
    const primaryStatus = await cell.status({ peer: "primary" });
    expect(edgeStatus.ok && edgeStatus.value).toMatchObject({
      peer: "edge",
      lastSeq: event.seq,
      backlog: 0,
    });
    expect(primaryStatus.ok && primaryStatus.value).toMatchObject({
      peer: "primary",
      lastSeq: 0,
      backlog: 1,
    });

    const page = await cell.readPage();
    expect(page.ok && page.value).toMatchObject({ peer: "edge", events: [] });
  });

  it("deletes the alarm even when the terminal failure callback throws", async () => {
    const store = new MemoryOutboxStore();
    store.append({ scope: "s2", entityType: "item", entityId: "1", op: "insert", data: {} });
    const storage = new MemoryCellStorage();
    const cell = new SyncCell(
      { id: { name: "s2" } },
      storage,
      new SyncFeed(store),
      {
        async send() {
          return Results.fail(ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", "Bad token"));
        },
      },
      {
        onTerminalFailure() {
          throw new Error("callback failed");
        },
      },
    );

    await expect(cell.alarm()).resolves.toBeUndefined();
    expect(storage.alarmAt).toBeNull();
  });

  it("backs off on transient failures and stops alarm on terminal auth errors", async () => {
    const store = new MemoryOutboxStore();
    store.append({ scope: "s2", entityType: "item", entityId: "1", op: "insert", data: {} });

    let mode: "transient" | "terminal" = "transient";
    const transport: SyncTransport = {
      async send() {
        return mode === "transient"
          ? Results.fail(ProblemFactory.standard.problem("SERVICE_UNAVAILABLE", "Offline"))
          : Results.fail(ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", "Bad token"));
      },
    };

    const storage = new MemoryCellStorage();
    const cell = new SyncCell({ id: { name: "s2" } }, storage, new SyncFeed(store), transport, {
      backoff: new BackoffPolicy({ baseDelayMs: 1_000, jitter: 0 }),
      now: () => 5_000,
    });

    await cell.alarm();
    expect(storage.alarmAt).toBe(6_000);

    // RescueSweep includes s2 on transient error.
    const rescue1 = await new RescueSweep(store).sweep();
    expect(rescue1.ok && rescue1.value.entries.length).toBe(1);

    // Terminal failure disarms and excludes s2 from future rescue sweeps.
    mode = "terminal";
    await cell.alarm();
    expect(storage.alarmAt).toBeNull();

    const rescue2 = await new RescueSweep(store).sweep();
    expect(rescue2.ok && rescue2.value.entries.length).toBe(0);
  });

  it("archives acknowledged events and prunes after retention window", async () => {
    const store = new MemoryOutboxStore();
    const e1 = store.append({
      scope: "s1",
      entityType: "item",
      entityId: "1",
      op: "insert",
      data: { a: 1 },
    });
    await store.ack("s1", "primary", e1.seq);

    const archivedObjects = new Map<string, string>();
    const archive: ArchiveSink = {
      async put(key, body) {
        archivedObjects.set(key, body);
        return { etag: "etag-1", size: body.length };
      },
    };

    const archiver = new OutboxArchiver(store, { retentionMs: 1_000 });
    const first = await archiver.sweep(archive, 10_000);
    expect(first.ok && first.value).toEqual({
      scanned: 1,
      archived: 1,
      pruned: 0,
      mayHaveMore: false,
    });
    expect(archivedObjects.size).toBe(1);

    // After retention window elapses, payload is pruned.
    const second = await archiver.sweep(archive, 12_000);
    expect(second.ok && second.value).toEqual({
      scanned: 0,
      archived: 0,
      pruned: 1,
      mayHaveMore: false,
    });
  });
});
