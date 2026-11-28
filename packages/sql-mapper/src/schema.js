import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { JsonReader, readSqlFiles, schemaDdl } from "@kerpa/schema";

export const DEFAULT_MIGRATIONS_DIR = "src/db/migrations";
export const DEFAULT_SCHEMA_FILE = "src/db/schema.json";

export class SchemaContext {
  constructor(db, tables) {
    this.db = db;
    this.tables = tables;
  }

  static async load(options = {}) {
    const root = resolve(options.root ?? process.cwd());
    const schemaFile = resolve(root, options.schemaFile ?? DEFAULT_SCHEMA_FILE);
    const { DatabaseSync } = await import("node:sqlite");
    const database = options.database === undefined ? undefined : resolve(root, options.database);
    const db =
      database === undefined
        ? new DatabaseSync(":memory:")
        : new DatabaseSync(database, { readOnly: true });

    try {
      db.exec("PRAGMA foreign_keys = ON;");
      if (database === undefined) {
        const configuredSql = options.sql !== undefined || options.migrationsDir !== undefined;
        const migrations = await readSqlFiles(
          root,
          options.sql ?? [options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR],
          { allowMissing: !configuredSql, allowEmpty: !configuredSql },
        );
        if (migrations.length > 0) {
          for (const migration of migrations) db.exec(migration.sql);
        } else if (existsSync(schemaFile)) {
          const schema = await new JsonReader(readFileSync(schemaFile, "utf8")).read();
          for (const ddl of schemaDdl(schema)) db.exec(ddl);
        }
      }
      return new SchemaContext(db, readTables(db));
    } catch (error) {
      db.close();
      throw error;
    }
  }

  prepare(sql) {
    return this.db.prepare(sql).columns();
  }

  column(table, column) {
    const tableName = this.tables.get(table.toLowerCase());
    return tableName?.get(column.toLowerCase());
  }

  columnNames(name) {
    const matches = [];
    const lower = name.toLowerCase();
    for (const [tableName, columns] of this.tables) {
      if (columns.has(lower)) matches.push({ table: tableName, column: columns.get(lower) });
    }
    return matches;
  }

  close() {
    this.db.close();
  }
}

function readTables(db) {
  const rows = db
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%'
         AND name NOT GLOB '_kerpa_*'
       ORDER BY name`,
    )
    .all();
  const tables = new Map();

  for (const row of rows) {
    const columns = db.prepare(`PRAGMA table_info(${quoteIdentifier(row.name)})`).all();
    tables.set(
      row.name.toLowerCase(),
      new Map(
        columns.map((column) => [
          column.name.toLowerCase(),
          {
            name: column.name,
            type: column.type,
            nullable: column.pk === 0 && column.notnull === 0,
          },
        ]),
      ),
    );
  }

  return tables;
}

function quoteIdentifier(name) {
  return `"${name.replaceAll('"', '""')}"`;
}
