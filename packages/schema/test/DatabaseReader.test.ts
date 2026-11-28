import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vite-plus/test";

import { DatabaseReader } from "../src/DatabaseReader.js";
import type { SchemaSource } from "../src/SchemaSource.js";

describe("DatabaseReader", () => {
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
