import { afterEach, describe, expect, it } from "vite-plus/test";

import { Database } from "../src/Database.js";
import { LocalSqliteClient } from "../src/LocalSqliteClient.js";
import type { Cardinality, SqlQuery } from "../src/SqlQuery.js";
import type { SqlValue } from "../src/SqlTypes.js";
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
    const result = await db.query(
      sqlQuery("UPDATE items SET id = :id", ["id"], "exec"),
      { id: 2 },
    );
    expect(unwrap(result)).toEqual({ changes: 1 });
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
