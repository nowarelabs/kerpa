import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vite-plus/test";

import { DatabaseReader } from "../src/DatabaseReader.js";
import { DdlReader } from "../src/DdlReader.js";
import { SchemaDiffer } from "../src/SchemaDiffer.js";
import { SchemaFingerprint } from "../src/SchemaFingerprint.js";
import type { SchemaSource } from "../src/SchemaSource.js";

function sourceOf(sqlite: DatabaseSync): SchemaSource {
  return {
    all<T>(sql: string): T[] {
      return sqlite.prepare(sql).all() as T[];
    },
  };
}

describe("canonical schema", () => {
  it("uses STRICT ANY and contextual primary-key nullability consistently", async () => {
    const ddl = `
      CREATE TABLE integer_key (id INTEGER PRIMARY KEY, value ANY) STRICT;
      CREATE TABLE text_key (id TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE required_text_key (id TEXT PRIMARY KEY NOT NULL, value TEXT);
      CREATE TABLE composite_key (a TEXT, b INTEGER, PRIMARY KEY (a, b));
      CREATE TABLE strict_composite (a TEXT, b INTEGER, PRIMARY KEY (a, b)) STRICT;
      CREATE TABLE without_rowid (a TEXT, b INTEGER, PRIMARY KEY (a, b)) WITHOUT ROWID;
    `;
    const parsed = await new DdlReader(ddl).read();
    const sqlite = new DatabaseSync(":memory:");

    try {
      sqlite.exec(ddl);
      const live = await new DatabaseReader(sourceOf(sqlite)).read();
      expect(SchemaFingerprint.canonicalJson(live)).toBe(SchemaFingerprint.canonicalJson(parsed));
      expect(parsed.tables.find((table) => table.name === "integer_key")).toEqual(
        expect.objectContaining({
          columns: expect.arrayContaining([
            expect.objectContaining({ name: "id", nullable: false }),
            expect.objectContaining({ name: "value", affinity: "any" }),
          ]),
        }),
      );
      expect(
        Object.fromEntries(
          parsed.tables.map((table) => [
            table.name,
            table.columns.filter((column) => column.primaryKey).map((column) => column.nullable),
          ]),
        ),
      ).toEqual({
        integer_key: [false],
        text_key: [true],
        required_text_key: [false],
        composite_key: [true, true],
        strict_composite: [false, false],
        without_rowid: [false, false],
      });
    } finally {
      sqlite.close();
    }
  });

  it("normalizes SQL formatting without changing literal contents", async () => {
    const first = await new DdlReader(`
      CREATE TABLE items (
        id INTEGER PRIMARY KEY,
        name TEXT DEFAULT 'a  , b',
        doubled INTEGER GENERATED ALWAYS AS (id+1) STORED
      );
      CREATE INDEX items_name ON items(name) WHERE name <> 'x';
      CREATE VIEW item_names AS SELECT id,name FROM items;
    `).read();
    const second = await new DdlReader(`
      CREATE TABLE items (
        id INTEGER PRIMARY KEY,
        name TEXT DEFAULT 'a  , b',
        doubled INTEGER GENERATED ALWAYS AS ( id + 1 ) STORED
      );
      CREATE INDEX items_name ON items ( name ) WHERE name<>'x';
      CREATE VIEW item_names AS SELECT id, name FROM items;
    `).read();
    const changedLiteral = await new DdlReader(`
      CREATE TABLE items (
        id INTEGER PRIMARY KEY,
        name TEXT DEFAULT 'a , b',
        doubled INTEGER GENERATED ALWAYS AS (id + 1) STORED
      );
      CREATE INDEX items_name ON items(name) WHERE name <> 'x';
      CREATE VIEW item_names AS SELECT id, name FROM items;
    `).read();

    expect(first.fingerprint).toBe(second.fingerprint);
    expect(first.fingerprint).not.toBe(changedLiteral.fingerprint);
    expect(first.tables[0]?.columns.find((column) => column.name === "name")?.default).toBe(
      "'a  , b'",
    );
  });

  it("reports semantic drift in constraints, indexes, generated columns, and views", async () => {
    const expected = await new DdlReader(`
      CREATE TABLE parents (id INTEGER PRIMARY KEY);
      CREATE TABLE children (
        id INTEGER PRIMARY KEY,
        parent_id INTEGER REFERENCES parents(id) ON DELETE CASCADE,
        name TEXT UNIQUE,
        doubled INTEGER GENERATED ALWAYS AS (id * 2) STORED
      );
      CREATE INDEX children_name ON children(name);
      CREATE VIEW child_names AS SELECT id, name FROM children;
    `).read();
    const actual = structuredClone(expected);
    const table = actual.tables.find((candidate) => candidate.name === "children")!;
    table.foreignKeys[0]!.onDelete = "SET NULL";
    table.uniques = [];
    table.columns.find((column) => column.name === "doubled")!.generated!.expression = "id * 3";
    table.indexes[0]!.sql = "CREATE INDEX children_name ON children(name DESC)";
    actual.views![0]!.sql = "CREATE VIEW child_names AS SELECT id FROM children";

    const differences = new SchemaDiffer(expected).compare(actual);
    expect(differences.map((difference) => difference.kind)).toEqual(
      expect.arrayContaining(["foreign-key", "missing-unique", "column", "index", "view"]),
    );
  });
});
