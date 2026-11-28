import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vite-plus/test";

import { DatabaseReader } from "../src/DatabaseReader.js";
import { DdlReader } from "../src/DdlReader.js";
import { JsonReader } from "../src/JsonReader.js";
import { SchemaFingerprint } from "../src/SchemaFingerprint.js";
import type { SchemaSource } from "../src/SchemaSource.js";
import { schemaDdl } from "../src/SchemaDdl.js";

const DDL = `
CREATE TABLE parents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE children (
  id INTEGER PRIMARY KEY,
  parent_id INTEGER NOT NULL REFERENCES parents(id) ON DELETE CASCADE ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  reviewer_id INTEGER REFERENCES parents ON DELETE SET NULL NOT DEFERRABLE,
  owner_id INTEGER REFERENCES parents DEFERRABLE INITIALLY DEFERRED,
  name TEXT DEFAULT 'guest',
  score INTEGER DEFAULT (1 + 2),
  doubled INTEGER GENERATED ALWAYS AS (score * 2) STORED,
  label TEXT AS (name || ':' || score) VIRTUAL,
  UNIQUE (parent_id, name)
);
CREATE UNIQUE INDEX children_active_name ON children(name) WHERE score > 0;
CREATE INDEX children_lower_name ON children(lower(name));
CREATE VIEW child_summary AS SELECT id, name, score, doubled, label FROM children;
`;

function sourceOf(sqlite: DatabaseSync): SchemaSource {
  return {
    all<T>(sql: string): T[] {
      return sqlite.prepare(sql).all() as T[];
    },
  };
}

describe("schema replay", () => {
  it("round-trips defaults, constraints, indexes, generated columns, and views", async () => {
    const parsed = await new DdlReader(DDL).read();
    const committed = await new JsonReader(SchemaFingerprint.toJson(parsed)).read();
    const sqlite = new DatabaseSync(":memory:");

    try {
      for (const statement of schemaDdl(committed)) sqlite.exec(statement);
      const replayed = await new DatabaseReader(sourceOf(sqlite)).read();

      expect(SchemaFingerprint.canonicalJson(replayed)).toBe(
        SchemaFingerprint.canonicalJson(committed),
      );
      const foreignKeys = replayed.tables.find((table) => table.name === "children")?.foreignKeys;
      expect(foreignKeys).toHaveLength(3);
      expect(foreignKeys).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            columns: ["parent_id"],
            deferred: true,
            initiallyDeferred: true,
            onDelete: "cascade",
            onUpdate: "restrict",
          }),
          expect.objectContaining({
            columns: ["reviewer_id"],
            toColumns: ["id"],
            onDelete: "set null",
            deferred: false,
          }),
          expect.objectContaining({
            columns: ["owner_id"],
            toColumns: ["id"],
            deferred: true,
            initiallyDeferred: true,
          }),
        ]),
      );

      sqlite.exec("INSERT INTO parents (code) VALUES ('p1');");
      sqlite.exec("INSERT INTO children (parent_id) VALUES (1);");
      expect(sqlite.prepare("SELECT name, score, doubled, label FROM child_summary").get()).toEqual(
        {
          name: "guest",
          score: 3,
          doubled: 6,
          label: "guest:3",
        },
      );
      expect(
        sqlite
          .prepare(
            "SELECT name FROM sqlite_master WHERE type IN ('index', 'view') AND name IN ('children_active_name', 'children_lower_name', 'child_summary') ORDER BY name",
          )
          .all(),
      ).toEqual([
        { name: "child_summary" },
        { name: "children_active_name" },
        { name: "children_lower_name" },
      ]);
    } finally {
      sqlite.close();
    }
  });

  it("preserves case-sensitive object spelling during canonical replay", async () => {
    const parsed = await new DdlReader(`
      CREATE TABLE MixedCase (id INTEGER PRIMARY KEY, Value TEXT);
      CREATE INDEX MixedIndex ON MixedCase(Value);
      CREATE VIEW MixedView AS SELECT Value FROM MixedCase;
    `).read();
    const sqlite = new DatabaseSync(":memory:");

    try {
      for (const statement of schemaDdl(parsed)) sqlite.exec(statement);
      expect(
        sqlite
          .prepare(
            "SELECT name FROM sqlite_master WHERE name IN ('MixedCase', 'MixedIndex', 'MixedView') ORDER BY name",
          )
          .all(),
      ).toEqual([{ name: "MixedCase" }, { name: "MixedIndex" }, { name: "MixedView" }]);
    } finally {
      sqlite.close();
    }
  });

  it("rejects replay metadata that could inject additional statements", async () => {
    const parsed = await new DdlReader(DDL).read();
    const table = parsed.tables.find((candidate) => candidate.name === "children")!;
    table.columns.find((column) => column.name === "name")!.default = "x'); DROP TABLE parents; --";

    expect(() => schemaDdl(parsed)).toThrow("Unsafe SQL expression");
  });
});
