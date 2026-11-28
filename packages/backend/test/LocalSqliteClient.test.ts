import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { Database } from "../src/Database.js";
import { LocalSqliteClient } from "../src/LocalSqliteClient.js";
import type { Result } from "../src/types.js";

const clients: LocalSqliteClient[] = [];
const directories: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const client of clients.splice(0)) client.close();
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

function client(path = ":memory:", readOnly = false): LocalSqliteClient {
  const value = new LocalSqliteClient(path, { readOnly });
  clients.push(value);
  return value;
}

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.problem.code}: ${result.problem.detail}`);
  return result.value;
}

async function temporaryDatabase(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "kerpa-sqlite-"));
  directories.push(directory);
  return join(directory, "db.sqlite3");
}

describe("LocalSqliteClient connection behavior", () => {
  it("enforces foreign keys on every connection", async () => {
    const db = new Database(client());
    await db.exec(`
      CREATE TABLE parents (id INTEGER PRIMARY KEY);
      CREATE TABLE children (id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES parents(id));
      INSERT INTO parents VALUES (1);
    `);
    const result = await db.run("INSERT INTO children VALUES (1, 99)");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem.code).toBe("VALIDATION_ERROR");
  });

  it("uses WAL and a busy timeout only when writable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const path = await temporaryDatabase();
    const writable = new Database(client(path));
    expect(unwrap(await writable.all<{ journal_mode: string }>("PRAGMA journal_mode"))).toEqual([
      { journal_mode: "wal" },
    ]);
    expect(unwrap(await writable.all<{ timeout: number }>("PRAGMA busy_timeout"))).toEqual([
      { timeout: 5000 },
    ]);
    await writable.exec("PRAGMA journal_mode = DELETE");
    writable.close();

    const readOnly = new Database(client(path, true));
    expect(unwrap(await readOnly.all<{ journal_mode: string }>("PRAGMA journal_mode"))).toEqual([
      { journal_mode: "delete" },
    ]);
    expect(unwrap(await readOnly.all<{ timeout: number }>("PRAGMA busy_timeout"))).toEqual([
      { timeout: 5000 },
    ]);
    const write = await readOnly.run("CREATE TABLE forbidden (id INTEGER)");
    expect(write.ok).toBe(false);
  });

  it("checks closed state for every operation and closes idempotently", async () => {
    const sqlite = client();
    sqlite.close();
    sqlite.close();
    expect(sqlite.closed).toBe(true);

    for (const result of [
      await sqlite.execute({ sql: "SELECT 1" }),
      await sqlite.batch([{ sql: "SELECT 1" }]),
      await sqlite.executeMultiple("SELECT 1"),
    ]) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.problem.code).toBe("SERVICE_UNAVAILABLE");
    }
    expect(() => sqlite.transaction(() => undefined)).toThrow("closed");
  });
});

describe("LocalSqliteClient values and statements", () => {
  it("preserves bigint inputs and normalizes booleans, dates and byte arrays", async () => {
    const db = new Database(client());
    await db.exec("CREATE TABLE values_table (big INTEGER, flag INTEGER, date TEXT, blob BLOB)");
    const big = 9007199254740993n;
    const date = new Date("2026-02-03T04:05:06.000Z");
    const bytes = new Uint8Array([9, 1, 2, 9]).subarray(1, 3);
    await db.run("INSERT INTO values_table VALUES (?, ?, ?, ?)", [big, true, date, bytes]);

    const normalized = unwrap(
      await db.all<{ kind: string; exact: number; flag: number; date: string; blob: string }>(
        "SELECT typeof(big) AS kind, big = ? AS exact, flag, date, hex(blob) AS blob FROM values_table",
        [big],
      ),
    );
    expect(normalized).toEqual([
      { kind: "integer", exact: 1, flag: 1, date: date.toISOString(), blob: "0102" },
    ]);
  });

  it("returns BLOB values as ArrayBuffer without exposing Uint8Array", async () => {
    const db = new Database(client());
    await db.exec("CREATE TABLE blobs (value BLOB)");
    const input = new Uint8Array([1, 2, 3]).buffer;
    await db.run("INSERT INTO blobs VALUES (?)", [input]);
    const rows = unwrap(await db.all<{ value: ArrayBuffer }>("SELECT value FROM blobs"));
    expect(rows[0]!.value).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(rows[0]!.value))).toEqual([1, 2, 3]);
  });

  it("runs string scripts and object statements atomically in batch", async () => {
    const db = new Database(client());
    const created = await db.batch([
      "CREATE TABLE items (id INTEGER PRIMARY KEY); INSERT INTO items VALUES (1);",
      { sql: "INSERT INTO items VALUES (?)", args: [2] },
    ]);
    expect(created.ok).toBe(true);
    expect(unwrap(await db.all<{ id: number }>("SELECT id FROM items ORDER BY id"))).toEqual([
      { id: 1 },
      { id: 2 },
    ]);

    const failed = await db.batch([
      { sql: "INSERT INTO items VALUES (?)", args: [3] },
      { sql: "INSERT INTO items VALUES (?)", args: [1] },
    ]);
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.problem.code).toBe("DUPLICATE_FIELD_ERROR");
    expect(unwrap(await db.all<{ id: number }>("SELECT id FROM items ORDER BY id"))).toEqual([
      { id: 1 },
      { id: 2 },
    ]);
  });

  it("rejects multi-statement object statements instead of executing only the first", async () => {
    const sqlite = client();
    const result = await sqlite.execute({
      sql: "CREATE TABLE items (id INTEGER); INSERT INTO items VALUES (1);",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem.code).toBe("INVALID_FORMAT");
    const tables = await sqlite.execute({
      sql: "SELECT name FROM sqlite_master WHERE name = 'items'",
    });
    expect(unwrap(tables).rows).toHaveLength(0);
  });
});
