import { afterEach, describe, expect, it } from "vite-plus/test";

import { Database } from "../src/Database.js";
import { LocalSqliteClient } from "../src/LocalSqliteClient.js";
import { Planner } from "../src/Planner.js";
import { RowDecoder } from "../src/RowDecoder.js";
import type { Cardinality, SqlQuery } from "../src/SqlQuery.js";
import type { InStatement, SqlValue } from "../src/SqlTypes.js";
import type { TableMeta } from "../src/table.js";
import type { Result } from "../src/types.js";

const clients: LocalSqliteClient[] = [];

afterEach(() => {
  for (const client of clients.splice(0)) client.close();
});

function memoryDatabase(): Database {
  const client = new LocalSqliteClient(":memory:");
  clients.push(client);
  return new Database(client);
}

class RecordingSqliteClient extends LocalSqliteClient {
  readonly statements: InStatement[] = [];

  override execute(stmt: InStatement): ReturnType<LocalSqliteClient["execute"]> {
    this.statements.push(stmt);
    return super.execute(stmt);
  }
}

function sqlQuery<P, R, C extends Cardinality>(
  sql: string,
  paramNames: readonly string[],
  cardinality: C,
): SqlQuery<P, R, C> {
  return { sql, paramNames, cardinality };
}

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.problem.code}: ${result.problem.detail}`);
  return result.value;
}

describe("Database typed query cardinality", () => {
  it("returns all rows for many", async () => {
    const db = memoryDatabase();
    await db.exec("CREATE TABLE items (id INTEGER); INSERT INTO items VALUES (1), (2), (3);");
    const result = await db.query(sqlQuery("SELECT id FROM items ORDER BY id", [], "many"), {});
    expect(unwrap(result)).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });

  it("returns a row or null for maybeOne but rejects multiple rows", async () => {
    const db = memoryDatabase();
    await db.exec("CREATE TABLE items (id INTEGER); INSERT INTO items VALUES (1);");
    const q = sqlQuery("SELECT id FROM items WHERE id = :id", ["id"], "maybeOne");
    expect(unwrap(await db.query(q, { id: 1 }))).toEqual({ id: 1 });
    expect(unwrap(await db.query(q, { id: 2 }))).toBeNull();

    await db.exec("INSERT INTO items VALUES (1);");
    const multiple = await db.query(sqlQuery("SELECT id FROM items", [], "maybeOne"), {});
    expect(multiple.ok).toBe(false);
    if (!multiple.ok) expect(multiple.problem.code).toBe("INVALID_STATE_TRANSITION");
  });

  it("requires exactly one row for one with standard problem codes", async () => {
    const db = memoryDatabase();
    await db.exec("CREATE TABLE items (id INTEGER)");
    const q = sqlQuery("SELECT id FROM items", [], "one");
    const missing = await db.query(q, {});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.problem.code).toBe("RESOURCE_NOT_FOUND");

    await db.exec("INSERT INTO items VALUES (1)");
    expect(unwrap(await db.query(q, {}))).toEqual({ id: 1 });
    await db.exec("INSERT INTO items VALUES (2)");
    const multiple = await db.query(q, {});
    expect(multiple.ok).toBe(false);
    if (!multiple.ok) expect(multiple.problem.code).toBe("INVALID_STATE_TRANSITION");
  });

  it("returns the run result for exec", async () => {
    const db = memoryDatabase();
    await db.exec("CREATE TABLE items (id INTEGER); INSERT INTO items VALUES (1);");
    const result = await db.query(sqlQuery("UPDATE items SET id = :id", ["id"], "exec"), { id: 2 });
    expect(unwrap(result)).toEqual({ changes: 1 });
  });

  it("exposes lastInsertRowid for insert mutations", async () => {
    const db = memoryDatabase();
    await db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT);");
    const result = await db.query(
      sqlQuery("INSERT INTO items (name) VALUES (:name)", ["name"], "exec"),
      { name: "first" },
    );

    expect(unwrap(result)).toEqual({ changes: 1, lastInsertRowid: 1 });

    const ignored = await db.query(
      sqlQuery(
        "INSERT OR IGNORE INTO items (id, name) VALUES (:id, :name)",
        ["id", "name"],
        "exec",
      ),
      { id: 1, name: "duplicate" },
    );
    expect(unwrap(ignored)).toEqual({ changes: 0 });
  });

  it("limits one and maybeOne read probes to two rows", async () => {
    const client = new RecordingSqliteClient(":memory:");
    clients.push(client);
    const db = new Database(client);
    await db.exec("CREATE TABLE items (id INTEGER); INSERT INTO items VALUES (1), (2), (3);");

    const maybeOne = await db.query(sqlQuery("SELECT id FROM items;", [], "maybeOne"), {});
    expect(maybeOne.ok).toBe(false);
    expect(client.statements.at(-1)).toEqual({
      sql: "SELECT * FROM (SELECT id FROM items\n) AS _kerpa_probe LIMIT 2",
      args: [],
    });

    const one = await db.query(
      sqlQuery(
        "WITH selected AS (SELECT id FROM items) SELECT id FROM selected -- trailing",
        [],
        "one",
      ),
      {},
    );
    expect(one.ok).toBe(false);
    expect(client.statements.at(-1)).toEqual({
      sql: "SELECT * FROM (WITH selected AS (SELECT id FROM items) SELECT id FROM selected\n) AS _kerpa_probe LIMIT 2",
      args: [],
    });

    const replaced = await db.query(
      sqlQuery("SELECT replace(CAST(id AS TEXT), '1', 'x') FROM items", [], "maybeOne"),
      {},
    );
    expect(replaced.ok).toBe(false);
    expect(client.statements.at(-1)).toEqual({
      sql: "SELECT * FROM (SELECT replace(CAST(id AS TEXT), '1', 'x') FROM items\n) AS _kerpa_probe LIMIT 2",
      args: [],
    });
  });

  it("does not wrap mutation RETURNING statements as subqueries", async () => {
    const client = new RecordingSqliteClient(":memory:");
    clients.push(client);
    const db = new Database(client);
    await db.exec("CREATE TABLE items (id INTEGER); INSERT INTO items VALUES (1), (2);");

    const result = await db.query(
      sqlQuery("UPDATE items SET id = id + 10 RETURNING id", [], "maybeOne"),
      {},
    );
    expect(result.ok).toBe(false);
    expect(client.statements.at(-1)).toEqual({
      sql: "UPDATE items SET id = id + 10 RETURNING id",
      args: [],
    });
  });

  it("does not report an insert rowid for CTE updates using replace", async () => {
    const db = memoryDatabase();
    await db.exec("CREATE TABLE items (id INTEGER); INSERT INTO items VALUES (1), (2);");

    const result = await db.run(
      "WITH changed AS (SELECT 1 AS value) UPDATE items SET id = replace(CAST(id AS TEXT), '1', '10') WHERE id IN (SELECT value FROM changed)",
    );
    expect(unwrap(result)).toEqual({ changes: 1 });
  });

  it("keeps offset pages stable when ordered values tie", async () => {
    const db = memoryDatabase();
    await db.exec(`
      CREATE TABLE posts (id INTEGER PRIMARY KEY, title TEXT);
      INSERT INTO posts VALUES (1, 'same'), (2, 'same'), (3, 'same');
    `);
    const table: TableMeta = {
      name: "posts",
      primaryKey: ["id"],
      columns: ["id", "title"],
      nullable: [],
      databaseDefaults: ["id"],
      generated: [],
      writable: ["id", "title"],
      defaults: {},
    };
    const planner = new Planner();
    const first = unwrap(planner.queryPlans(table, { orderBy: "title", limit: 1, offset: 0 }));
    const second = unwrap(planner.queryPlans(table, { orderBy: "title", limit: 1, offset: 1 }));
    const batch = unwrap(
      await db.batch([
        { sql: first.selectSql, args: first.selectArgs },
        { sql: second.selectSql, args: second.selectArgs },
      ]),
    );

    expect(RowDecoder.all<{ id: number }>(batch[0]!).map((row) => row.id)).toEqual([1]);
    expect(RowDecoder.all<{ id: number }>(batch[1]!).map((row) => row.id)).toEqual([2]);
  });

  it("binds repeated names positionally", () => {
    const db = memoryDatabase();
    const q = sqlQuery<Record<string, SqlValue>, unknown, "exec">(
      "UPDATE items SET id = :id WHERE id = @id",
      ["id"],
      "exec",
    );
    const statement = db.bind(q, { id: 8 });
    expect(statement).toEqual({ sql: "UPDATE items SET id = ? WHERE id = ?", args: [8, 8] });
  });

  it("maps binding and statement-shape errors to INVALID_FORMAT results", async () => {
    const db = memoryDatabase();
    const missing = await db.query(sqlQuery("SELECT :id", ["id"], "many"), {});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.problem.code).toBe("INVALID_FORMAT");

    const positional = await db.query(sqlQuery("SELECT ?", [], "many"), {});
    expect(positional.ok).toBe(false);
    if (!positional.ok) expect(positional.problem.code).toBe("INVALID_FORMAT");

    const multiple = await db.query(sqlQuery("SELECT 1; SELECT 2", [], "many"), {});
    expect(multiple.ok).toBe(false);
    if (!multiple.ok) expect(multiple.problem.code).toBe("INVALID_FORMAT");
  });
});
