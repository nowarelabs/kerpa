import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "vite-plus/test";

import { openDatabase } from "@kerpa/backend/sqlite";

import { MemoryArchiveSink } from "../src/ArchiveSinks.ts";
import { FileArchiveSink } from "../src/FileArchiveSink.ts";
import { SqlOutboxStore } from "../src/SqlOutboxStore.ts";

async function store() {
  const db = await openDatabase({ file: ":memory:" });
  for (const statement of SqlOutboxStore.schema()) {
    const result = await db.exec(statement);
    if (!result.ok) throw new Error(result.problem.detail);
  }
  return { db, outbox: new SqlOutboxStore(db) };
}

test("appends events, assigns per-scope sequences and reads a page", async () => {
  const { db, outbox } = await store();
  try {
    const first = await outbox.append({
      scope: "store-1",
      entityType: "sale",
      entityId: "sale-1",
      op: "insert",
      data: { total: 100 },
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.seq).toBe(1);

    const second = await outbox.append({
      scope: "store-1",
      entityType: "sale",
      entityId: "sale-2",
      op: "insert",
      data: { total: 50 },
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.seq).toBe(2);

    const other = await outbox.append({
      scope: "store-2",
      entityType: "sale",
      entityId: "sale-3",
      op: "insert",
      data: {},
    });
    expect(other.ok).toBe(true);
    if (!other.ok) return;
    expect(other.value.seq).toBe(1);

    const page = await outbox.readPage("store-1", "primary", 10);
    expect(page.ok).toBe(true);
    if (!page.ok) return;
    expect(page.value.events.map((event) => event.entityId)).toEqual(["sale-1", "sale-2"]);
    expect(page.value.hasMore).toBe(false);
  } finally {
    db.close();
  }
});

test("acknowledges, reports backlog and archives acknowledged events", async () => {
  const { db, outbox } = await store();
  try {
    for (const id of ["a", "b", "c"]) {
      const appended = await outbox.append({
        scope: "store-1",
        entityType: "sale",
        entityId: id,
        op: "insert",
        data: { id },
      });
      expect(appended.ok).toBe(true);
    }

    const before = await outbox.status("store-1", "primary");
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    expect(before.value.headSeq).toBe(3);
    expect(before.value.backlog).toBe(3);

    const acked = await outbox.ack("store-1", "primary", 2);
    expect(acked.ok).toBe(true);

    const after = await outbox.status("store-1", "primary");
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.value.lastSeq).toBe(2);
    expect(after.value.backlog).toBe(1);

    const backlog = await outbox.backlog();
    expect(backlog.ok).toBe(true);
    if (!backlog.ok) return;
    expect(backlog.value).toEqual([
      { scope: "store-1", peer: "primary", backlog: 1, lastError: null },
    ]);

    const toArchive = await outbox.listToArchive(10);
    expect(toArchive.ok).toBe(true);
    if (!toArchive.ok) return;
    expect(toArchive.value.map((event) => event.entityId)).toEqual(["a", "b"]);

    const sink = new MemoryArchiveSink();
    const event = toArchive.value[0]!;
    const body = JSON.stringify(event);
    const stored = await sink.put(`store-1/${event.id}.json`, body);
    const marked = await outbox.markArchived(event, {
      id: event.id,
      objectKey: `store-1/${event.id}.json`,
      etag: stored.etag,
      sizeBytes: stored.size,
      archivedAt: Date.now(),
    });
    expect(marked.ok).toBe(true);
    if (!marked.ok) return;
    expect(marked.value).toBe(true);

    const again = await outbox.listToArchive(10);
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.value.map((entry) => entry.entityId)).toEqual(["b"]);
  } finally {
    db.close();
  }
});

test("rejects an acknowledgement beyond the head", async () => {
  const { db, outbox } = await store();
  try {
    await outbox.append({
      scope: "store-1",
      entityType: "sale",
      entityId: "a",
      op: "insert",
      data: {},
    });
    const acked = await outbox.ack("store-1", "primary", 10);
    expect(acked.ok).toBe(false);
  } finally {
    db.close();
  }
});

test("writes a filesystem archive and rejects escaping keys", async () => {
  const root = await mkdtemp(join(tmpdir(), "kerpa-archive-"));
  try {
    const sink = new FileArchiveSink({ root });
    const result = await sink.put("store-1/event.json", '{"ok":true}');
    expect(result.size).toBeGreaterThan(0);
    expect(await readFile(join(root, "store-1/event.json"), "utf8")).toBe('{"ok":true}');
    await expect(sink.put("../escape.json", "{}")).rejects.toThrow("escapes");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
