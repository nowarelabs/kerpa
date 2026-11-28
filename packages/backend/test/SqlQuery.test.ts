import { describe, expect, it } from "vite-plus/test";

import { analyseSql, QueryBinder, type SqlQuery, statementKeyword } from "../src/SqlQuery.js";
import type { SqlValue } from "../src/SqlTypes.js";

function query(
  sql: string,
  paramNames: readonly string[] = [],
): SqlQuery<Record<string, SqlValue>, { id: number }, "many"> {
  return { sql, paramNames, cardinality: "many" };
}

describe("SQL named-placeholder analysis", () => {
  it("ignores quoted text, identifiers and comments and preserves repeated parameters", () => {
    const sql = [
      "SELECT ':ignored', \"@ignored\", `$ignored`, [:ignored]",
      "-- :line",
      "/* :block */",
      "WHERE a = :id OR b = @id OR c = $other;",
    ].join("\n");
    const analysis = analyseSql(sql);

    expect(analysis.paramNames).toEqual(["id", "other"]);
    expect(analysis.placeholders).toEqual(["id", "id", "other"]);
    expect(analysis.sql).toBe(
      [
        "SELECT ':ignored', \"@ignored\", `$ignored`, [:ignored]",
        "-- :line",
        "/* :block */",
        "WHERE a = ? OR b = ? OR c = ?;",
      ].join("\n"),
    );
    expect(QueryBinder.bind(query(sql, ["id", "other"]), { id: 7, other: "x" }).args).toEqual([
      7,
      7,
      "x",
    ]);
  });

  it("accepts one trailing semicolon followed by comments", () => {
    expect(analyseSql("SELECT 1; -- done\n /* still done */").sql).toBe(
      "SELECT 1; -- done\n /* still done */",
    );
  });

  it("accepts semicolons and question marks inside quoted values", () => {
    const sql = "SELECT ';' AS semi, '?' AS question, \"?\" AS quoted_identifier;";
    const analysis = analyseSql(sql);

    expect(analysis.sql).toBe(sql);
    expect(analysis.paramNames).toEqual([]);
    expect(analysis.tokens.filter((token) => token.kind === "semicolon")).toHaveLength(1);
    expect(analysis.tokens.filter((token) => token.kind === "positional")).toHaveLength(0);
  });

  it("shares Unicode and dollar-containing parameter names with the mapper", () => {
    const sql = "SELECT :café, @na$me, $id, :café";
    const analysis = analyseSql(sql);

    expect(analysis.paramNames).toEqual(["café", "na$me", "id"]);
    expect(analysis.placeholders).toEqual(["café", "na$me", "id", "café"]);
    expect(
      QueryBinder.bind(query(sql, analysis.paramNames), { café: "x", na$me: 2, id: 3 }).args,
    ).toEqual(["x", 2, 3, "x"]);
  });

  it.each([
    ["SELECT ?", "raw positional"],
    ["SELECT ?1", "raw positional"],
    ["SELECT 1; SELECT 2", "multiple statements"],
    ["SELECT 1;;", "multiple statements"],
    ["SELECT 'unterminated", "unterminated"],
    ["SELECT 1 /* unterminated", "unterminated"],
    ["-- only a comment", "executable statement"],
  ])("rejects invalid statement shape: %s", (sql, message) => {
    expect(() => analyseSql(sql)).toThrow(message);
  });
});

describe("SQL statement keywords", () => {
  it.each([
    ["SELECT replace(name, 'a', 'b') FROM items", "select"],
    ["REPLACE INTO items (id) VALUES (1)", "replace"],
    ["WITH x AS (SELECT 1) SELECT replace('a', 'a', 'b')", "select"],
    ["WITH x AS (SELECT 1) INSERT INTO items (id) SELECT * FROM x", "insert"],
    ["WITH x AS (SELECT 1) UPDATE items SET id = replace(id, '1', '2')", "update"],
    ["WITH x AS (SELECT 1) DELETE FROM items WHERE id IN (SELECT * FROM x)", "delete"],
    [
      'WITH RECURSIVE "numbers"(n) AS MATERIALIZED (SELECT 1), other AS (SELECT 2) SELECT * FROM numbers',
      "select",
    ],
  ])("identifies the main statement in %s", (sql, expected) => {
    expect(statementKeyword(analyseSql(sql).tokens)).toBe(expected);
  });
});

describe("QueryBinder parameter contract", () => {
  it("returns positional statements and supports null-prototype parameter objects", () => {
    const params = Object.assign(Object.create(null) as Record<string, SqlValue>, { id: 4 });
    const bound = QueryBinder.toStatement(query("SELECT :id, @id", ["id"]), params);
    expect(bound).toEqual({ sql: "SELECT ?, ?", args: [4, 4] });
  });

  it("rejects omitted, unknown and unsupported values", () => {
    expect(() => QueryBinder.bind(query("SELECT :id", ["id"]), {})).toThrow(
      "Missing SQL parameter",
    );
    expect(() => QueryBinder.bind(query("SELECT :id", ["id"]), { id: 1, extra: 2 })).toThrow(
      "Unknown SQL parameter",
    );
    expect(() => QueryBinder.bind(query("SELECT 1"), { toString: "not inherited" })).toThrow(
      "Unknown SQL parameter",
    );
    expect(() => QueryBinder.bind(query("SELECT :id", ["id"]), { id: undefined } as never)).toThrow(
      "Unsupported SQL value",
    );
    expect(() => QueryBinder.bind(query("SELECT :id", ["id"]), { id: Number.NaN })).toThrow(
      "Unsupported SQL value",
    );
  });

  it("rejects arrays, class instances and inherited parameters without reading them", () => {
    const params = Object.create({
      get id(): number {
        throw new Error("prototype getter must not run");
      },
    });
    expect(() => QueryBinder.bind(query("SELECT :id", ["id"]), params)).toThrow("plain, non-array");
    expect(() => QueryBinder.bind(query("SELECT 1"), [] as never)).toThrow("plain, non-array");
    class Params {
      id = 1;
    }
    expect(() => QueryBinder.bind(query("SELECT :id", ["id"]), new Params() as never)).toThrow(
      "plain, non-array",
    );
  });

  it("validates first-occurrence paramNames metadata exactly", () => {
    expect(() => QueryBinder.bind(query("SELECT :id", []), { id: 1 })).toThrow("paramNames");
    expect(() => QueryBinder.bind(query("SELECT :a, :b", ["b", "a"]), { a: 1, b: 2 })).toThrow(
      "paramNames",
    );
    expect(() => QueryBinder.bind(query("SELECT :a", ["a", "a"]), { a: 1 })).toThrow("paramNames");
  });

  it("accepts every supported SQL value and rejects invalid dates", () => {
    const values: SqlValue[] = [
      null,
      "text",
      2,
      2n,
      true,
      new Date("2026-01-01T00:00:00.000Z"),
      new Uint8Array([1, 2]),
      new ArrayBuffer(2),
    ];
    for (const value of values) {
      expect(() => QueryBinder.bind(query("SELECT :value", ["value"]), { value })).not.toThrow();
    }
    expect(() =>
      QueryBinder.bind(query("SELECT :value", ["value"]), { value: new Date(Number.NaN) }),
    ).toThrow("Unsupported SQL value");
  });
});
