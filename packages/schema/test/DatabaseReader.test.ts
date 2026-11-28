import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vite-plus/test";

import { DatabaseReader } from "../src/DatabaseReader.js";
import { DdlReader } from "../src/DdlReader.js";
import type { SchemaSource } from "../src/SchemaSource.js";

describe("DatabaseReader", () => {
  it("retains generated column expressions from DDL and live databases", async () => {
    const ddl = `CREATE TABLE metrics (
      id INTEGER PRIMARY KEY,
      quantity INTEGER NOT NULL,
      doubled INTEGER GENERATED ALWAYS AS (quantity * 2) STORED,
      label TEXT AS (printf('%d', quantity)) VIRTUAL
    );`;
    const parsed = await new DdlReader(ddl).read();
    expect(parsed.tables[0]?.columns.slice(2).map((column) => column.generated)).toEqual([
      { expression: "quantity * 2", stored: true },
      { expression: "printf('%d', quantity)", stored: false },
    ]);

    const sqlite = new DatabaseSync(":memory:");
    try {
      sqlite.exec(ddl);
      const source: SchemaSource = {
        all<T>(sql: string): T[] {
          return sqlite.prepare(sql).all() as T[];
        },
      };
      const live = await new DatabaseReader(source).load();
      expect(live.tables[0]?.columns.slice(2).map((column) => column.generated)).toEqual([
        { expression: "quantity * 2", stored: true },
        { expression: "printf('%d', quantity)", stored: false },
      ]);
    } finally {
      sqlite.close();
    }
  });

  it("excludes SQLite and Kerpa migration bookkeeping tables", async () => {
    const sqlite = new DatabaseSync(":memory:");
    try {
      sqlite.exec(`
        CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE _kerpa_migrations (
          name TEXT PRIMARY KEY,
          checksum TEXT NOT NULL,
          applied_at INTEGER NOT NULL
        );
      `);
      const source: SchemaSource = {
        all<T>(sql: string): T[] {
          return sqlite.prepare(sql).all() as T[];
        },
      };

      const schema = await new DatabaseReader(source).load();
      expect(schema.tables.map((table) => table.name)).toEqual(["users"]);
    } finally {
      sqlite.close();
    }
  });
});
