import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { CollectionStore } from "../src/CollectionStore.js";
import { Database } from "../src/Database.js";
import { EntityStore } from "../src/EntityStore.js";
import { LocalSqliteClient } from "../src/LocalSqliteClient.js";
import { PresenceStore } from "../src/PresenceStore.js";
import { StagingStore } from "../src/StagingStore.js";
import { TableCodecs } from "../src/TableCodecs.js";
import type { TableMeta } from "../src/table.js";
import type { Result } from "../src/types.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.problem.code}: ${result.problem.detail}`);
  return result.value;
}

const notesMeta: TableMeta = {
  name: "notes",
  primaryKey: ["id"],
  columns: ["id", "title", "tags", "favorited", "revision", "updated_at"],
  nullable: [],
  databaseDefaults: [],
  generated: [],
  writable: ["id", "title", "tags", "favorited", "revision", "updated_at"],
  defaults: { updated_at: "now" },
  normalisers: { title: "text" },
  codecs: { tags: "json", favorited: "boolean" },
  updatedAt: "updated_at",
};

async function setup() {
  const client = new LocalSqliteClient(":memory:");
  const db = new Database(client);
  await db.exec(`
    CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT NOT NULL, tags TEXT NOT NULL, favorited INTEGER NOT NULL, revision INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE index_entries (item_id TEXT PRIMARY KEY, rank INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE index_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE presence_sessions (session TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, note_id TEXT, last_seen INTEGER NOT NULL);
    CREATE TABLE staging_entries (id TEXT PRIMARY KEY, kind TEXT NOT NULL, note_id TEXT, payload TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, pulled_at INTEGER, sunset_at INTEGER);
  `);
  return { client, db };
}

describe("EntityStore", () => {
  it("creates idempotently, updates only on change and bumps revision", async () => {
    const { client, db } = await setup();
    let now = 100;
    const store = new EntityStore({
      db,
      table: notesMeta,
      id: "n1",
      now: () => now,
      revisionColumn: "revision",
    });

    const created = unwrap(
      await store.create(
        { id: "n1", title: "Hello", tags: ["a"], favorited: true, revision: 1, updated_at: 100 },
        { ignore: true },
      ),
    );
    expect(created).toMatchObject({ title: "Hello", tags: ["a"], favorited: true });

    const again = unwrap(
      await store.create(
        { id: "n1", title: "Other", tags: [], favorited: false, revision: 9, updated_at: 100 },
        { ignore: true },
      ),
    );
    expect(again).toMatchObject({ title: "Hello", tags: ["a"], favorited: true });

    const unchanged = unwrap(await store.update({ title: "Hello", tags: ["a"] }));
    expect(unchanged).toMatchObject({ revision: 1, updated_at: 100 });

    now = 250;
    const changed = unwrap(await store.update({ title: "Changed" }));
    expect(changed).toMatchObject({ title: "Changed", revision: 2, updated_at: 250 });

    const whitespace = unwrap(await store.update({ title: "  Changed  " }));
    expect(whitespace).toMatchObject({ title: "Changed", revision: 2, updated_at: 250 });

    const toggled = unwrap(await store.toggle("favorited"));
    expect(toggled).toMatchObject({ favorited: false, revision: 3 });

    const removed = unwrap(await store.delete());
    expect(removed).toMatchObject({ id: "n1", title: "Changed" });
    expect(unwrap(await store.state())).toBeNull();
    client.close();
  });

  it("seeds once behind a durable flag", async () => {
    const { client, db } = await setup();
    const store = new EntityStore({ db, table: notesMeta, id: "n1" });
    const rows = [
      { id: "n1", title: "Seed", tags: [], favorited: false, revision: 1, updated_at: 1 },
    ];
    unwrap(await store.seed(rows, "notes:seed"));
    unwrap(await store.update({ title: "Edited" }));
    unwrap(await store.seed(rows, "notes:seed"));
    expect(unwrap(await store.state())).toMatchObject({ title: "Edited" });
    client.close();
  });
});

describe("CollectionStore", () => {
  it("seeds once, adds idempotently and pages by rank", async () => {
    const { client, db } = await setup();
    const collection = new CollectionStore({ db });
    unwrap(await collection.seed(["a", "b"]));
    unwrap(await collection.seed(["c"]));
    expect(unwrap(await collection.all())).toEqual(["a", "b"]);

    unwrap(await collection.add("c"));
    unwrap(await collection.add("c"));
    const page = unwrap(await collection.page({ limit: 2, offset: 0 }));
    expect(page.ids).toEqual(["c", "a"]);
    expect(page.total).toBe(3);
    expect(page.hasMore).toBe(true);
    unwrap(await collection.hide("c"));
    expect(unwrap(await collection.all())).toEqual(["a", "b"]);
    client.close();
  });
});

describe("PresenceStore", () => {
  it("treats sessions as leases and prunes stale rows", async () => {
    const { client, db } = await setup();
    const presence = new PresenceStore(db, 1000);
    unwrap(await presence.join({ session: "s1", name: "A", color: "#f00", now: 100 }));
    expect(unwrap(await presence.list(500))).toHaveLength(1);
    expect(unwrap(await presence.list(2000))).toEqual([]);
    unwrap(await presence.join({ session: "s2", name: "B", color: "#0f0", now: 2000 }));
    unwrap(await presence.leave("s2"));
    expect(unwrap(await presence.list(2100))).toEqual([]);
    client.close();
  });
});

describe("StagingStore", () => {
  it("upserts latest state, marks pulled and sunsets", async () => {
    const { client, db } = await setup();
    const staging = new StagingStore(db);
    unwrap(await staging.upsert({ id: "note:n1", kind: "note", noteId: "n1", payload: { v: 1 }, now: 10 }));
    unwrap(await staging.upsert({ id: "note:n1", kind: "note", noteId: "n1", payload: { v: 1 }, now: 20 }));
    let page = unwrap(await staging.page());
    expect(page.entries[0]).toMatchObject({ updatedAt: 10, pulledAt: null });
    expect(page.pending).toBe(1);

    unwrap(await staging.markPulled(["note:n1"], 30));
    page = unwrap(await staging.page());
    expect(page.pulled).toBe(1);
    expect(unwrap(await staging.sunset(30))).toBe(1);
    expect(unwrap(await staging.counts())).toEqual({ pending: 0, pulled: 0, total: 0 });

    unwrap(await staging.stageDeleted("n1", { id: "n1" }, { now: 40 }));
    const after = unwrap(await staging.page());
    expect(after.entries[0]).toMatchObject({ id: "delete:n1", kind: "note.deleted" });
    client.close();
  });
});

describe("LocalSqliteServer", () => {
  it("serves the HTTP SQL wire format over loopback", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kerpa-server-"));
    const { startLocalSqliteServer, isLocalSqliteServerRunning } = await import(
      "../src/LocalSqliteServer.js"
    );
    const server = await startLocalSqliteServer({
      root: dir,
      file: join(dir, "db.sqlite3"),
      service: "test-db",
    });
    try {
      expect(await isLocalSqliteServerRunning(server.url, "test-db")).toBe(true);
      const ping = await fetch(`${server.url}/ping`).then((r) => r.json());
      expect(ping).toEqual({ ok: true, service: "test-db" });

      const created = await fetch(`${server.url}/exec`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sql: "CREATE TABLE items (id TEXT PRIMARY KEY, blob BLOB);" }),
      });
      expect(created.ok).toBe(true);
      const query = await fetch(`${server.url}/query`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sql: "SELECT 1 AS n" }),
      });
      expect(await query.json()).toMatchObject({ columns: ["n"], rows: [[1]] });
    } finally {
      await server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
