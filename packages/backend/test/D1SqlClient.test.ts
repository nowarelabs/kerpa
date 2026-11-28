import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vite-plus/test";

import { Database } from "../src/Database.js";
import { RowDecoder } from "../src/RowDecoder.js";
import {
  D1SqlClient,
  type D1DatabaseLike,
  type D1Input,
  type D1PreparedStatementLike,
  type D1ResultLike,
  type D1SessionLike,
} from "../src/D1SqlClient.js";
import type { Result } from "../src/types.js";

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.problem.code}: ${result.problem.detail}`);
  return result.value;
}

class FakeD1Statement implements D1PreparedStatementLike {
  constructor(
    private readonly database: DatabaseSync,
    readonly sql: string,
    private readonly values: D1Input[] = [],
  ) {}

  bind(...values: D1Input[]): D1PreparedStatementLike {
    return new FakeD1Statement(this.database, this.sql, values);
  }

  async run(): Promise<D1ResultLike> {
    const args = this.values.map((value) => {
      if (value instanceof ArrayBuffer) return new Uint8Array(value);
      if (typeof value === "boolean") return value ? 1 : 0;
      return value;
    });
    const statement = this.database.prepare(this.sql);
    const columns = (statement as unknown as { columns(): Array<{ name: string }> })
      .columns()
      .map((column) => column.name);

    if (columns.length > 0) {
      const records = statement.all(...args) as Array<Record<string, unknown>>;
      return {
        success: true,
        meta: { changes: 0, last_row_id: 0 },
        results: records.map((record) =>
          Object.fromEntries(
            Object.entries(record).map(([name, value]) => [
              name,
              value instanceof Uint8Array ? Array.from(value) : value,
            ]),
          ),
        ),
      };
    }

    const info = statement.run(...args);
    const rowid = this.database.prepare("SELECT last_insert_rowid() AS value").get() as {
      value: number;
    };
    return {
      success: true,
      meta: { changes: Number(info.changes), last_row_id: Number(rowid.value) },
      results: [],
    };
  }
}

class FakeD1Session implements D1SessionLike {
  constructor(private readonly database: FakeD1Database) {}

  prepare(sql: string): D1PreparedStatementLike {
    return new FakeD1Statement(this.database.connection, sql);
  }

  batch(statements: D1PreparedStatementLike[]): Promise<D1ResultLike[]> {
    return this.database.batch(statements);
  }
}

class FakeD1Database implements D1DatabaseLike {
  readonly connection = new DatabaseSync(":memory:");
  readonly sessions: Array<"first-primary" | "first-unconstrained" | undefined> = [];
  batchCalls = 0;

  prepare(sql: string): D1PreparedStatementLike {
    return new FakeD1Statement(this.connection, sql);
  }

  async batch(statements: D1PreparedStatementLike[]): Promise<D1ResultLike[]> {
    this.batchCalls += 1;
    this.connection.exec("BEGIN IMMEDIATE");
    try {
      const results: D1ResultLike[] = [];
      for (const statement of statements) results.push(await statement.run());
      this.connection.exec("COMMIT");
      return results;
    } catch (error) {
      this.connection.exec("ROLLBACK");
      throw error;
    }
  }

  async exec(sql: string): Promise<unknown> {
    this.connection.exec(sql);
    return { count: 1 };
  }

  withSession(constraint?: "first-primary" | "first-unconstrained"): D1SessionLike {
    this.sessions.push(constraint);
    return new FakeD1Session(this);
  }
}

describe("D1SqlClient", () => {
  it("executes prepared statements, scripts and atomic batches", async () => {
    const database = new FakeD1Database();
    const client = new D1SqlClient(database);
    const db = new Database(client);
    const date = new Date("2026-02-03T04:05:06.000Z");
    const bytes = new Uint8Array([1, 2, 3]);

    await db.exec(
      "CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT UNIQUE, flag INTEGER, date TEXT, blob BLOB);",
    );
    const inserted = await db.run(
      "INSERT INTO items (name, flag, date, blob) VALUES (?, ?, ?, ?)",
      ["first", true, date, bytes],
    );
    expect(unwrap(inserted)).toEqual({ changes: 1, lastInsertRowid: 1 });

    const rows = unwrap(
      await db.all<{ flag: number; date: string; blob: ArrayBuffer }>(
        "SELECT flag, date, blob FROM items",
      ),
    );
    expect(rows[0]!.flag).toBe(1);
    expect(rows[0]!.date).toBe(date.toISOString());
    expect(Array.from(new Uint8Array(rows[0]!.blob))).toEqual([1, 2, 3]);

    const batch = unwrap(
      await db.batch([
        { sql: "INSERT INTO items (name) VALUES (?)", args: ["second"] },
        { sql: "INSERT INTO items (name) VALUES (?)", args: ["third"] },
      ]),
    );
    expect(batch.map((result) => result.rowsAffected)).toEqual([1, 1]);
    expect(batch.map((result) => result.lastInsertRowid)).toEqual([2, 3]);

    const failed = await db.batch([
      { sql: "INSERT INTO items (name) VALUES (?)", args: ["fourth"] },
      { sql: "INSERT INTO items (name) VALUES (?)", args: ["first"] },
    ]);
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.problem.code).toBe("DUPLICATE_FIELD_ERROR");
    expect(unwrap(await db.all<{ count: number }>("SELECT COUNT(*) AS count FROM items"))).toEqual([
      { count: 3 },
    ]);
  });

  it("delegates count and page reads to one D1 session batch", async () => {
    const database = new FakeD1Database();
    const db = new Database(new D1SqlClient(database, { session: "first-primary" }));
    await db.exec(
      "CREATE TABLE items (id INTEGER PRIMARY KEY); INSERT INTO items VALUES (1), (2), (3);",
    );

    const results = unwrap(
      await db.batch([
        "SELECT COUNT(*) AS total FROM items",
        "SELECT id FROM items ORDER BY id LIMIT 1",
      ]),
    );

    expect(database.batchCalls).toBe(1);
    expect(RowDecoder.first<{ total: number }>(results[0]!)).toEqual({ total: 3 });
    expect(RowDecoder.all<{ id: number }>(results[1]!)).toEqual([{ id: 1 }]);
  });

  it("rejects unsupported bigint parameters and multi-statement objects", async () => {
    const database = new FakeD1Database();
    const client = new D1SqlClient(database);

    const bigint = await client.execute({ sql: "SELECT ?", args: [1n] });
    expect(bigint.ok).toBe(false);
    if (!bigint.ok) expect(bigint.problem.code).toBe("INVALID_FORMAT");

    const multiple = await client.execute("SELECT 1; SELECT 2");
    expect(multiple.ok).toBe(false);
    if (!multiple.ok) expect(multiple.problem.code).toBe("INVALID_FORMAT");
  });

  it("uses D1 sessions when requested and closes idempotently", async () => {
    const database = new FakeD1Database();
    const client = new D1SqlClient(database, { session: "first-primary" });
    const db = new Database(client);

    expect(database.sessions).toEqual(["first-primary"]);
    expect(unwrap(await db.all("SELECT 1 AS value"))).toEqual([{ value: 1 }]);
    client.close();
    client.close();
    expect(client.closed).toBe(true);

    for (const result of [
      await client.execute("SELECT 1"),
      await client.batch([{ sql: "SELECT 1" }]),
      await client.executeMultiple("SELECT 1"),
    ]) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.problem.code).toBe("SERVICE_UNAVAILABLE");
    }
  });
});
