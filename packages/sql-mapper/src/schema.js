import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

import { JsonReader } from "@kerpa/schema";

export const DEFAULT_MIGRATIONS_DIR = "src/db/migrations";
export const DEFAULT_SCHEMA_FILE = "src/db/schema.json";

export class SchemaContext {
  constructor(db, tables) {
    this.db = db;
    this.tables = tables;
  }

  static async load(options = {}) {
    const root = resolve(options.root ?? process.cwd());
    const migrationsDir = resolve(root, options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR);
    const schemaFile = resolve(root, options.schemaFile ?? DEFAULT_SCHEMA_FILE);
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(":memory:");

    try {
      db.exec("PRAGMA foreign_keys = ON;");
      const migrations = existsSync(migrationsDir) ? migrationFiles(migrationsDir) : [];
      if (migrations.length > 0) {
        for (const migration of migrations) db.exec(migration.sql);
      } else if (existsSync(schemaFile)) {
        const schema = await new JsonReader(readFileSync(schemaFile, "utf8")).read();
        for (const table of schema.tables) db.exec(tableDdl(table));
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

function migrationFiles(directory) {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort(compareCodePoints)
    .map((name) => ({ name, sql: readFileSync(join(directory, name), "utf8") }));
}

function readTables(db) {
  const rows = db
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%'
         AND name NOT LIKE '\\_kerpa\\_%' ESCAPE '\\'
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

function tableDdl(table) {
  const compositeKey = table.primaryKey.length > 1;
  const columns = table.columns.map((column) => {
    const type = column.type === "" ? "BLOB" : column.type;
    if (!/^[A-Za-z0-9_ ]+(?:\(\s*\d+\s*(?:,\s*\d+\s*)?\))?$/.test(type)) {
      throw new Error(`Unsafe declared type for ${table.name}.${column.name}.`);
    }
    const parts = [`${quoteIdentifier(column.name)} ${type}`];
    if (!compositeKey && table.primaryKey.includes(column.name)) parts.push("PRIMARY KEY");
    else if (!column.nullable) parts.push("NOT NULL");
    return parts.join(" ");
  });
  if (compositeKey) {
    columns.push(`PRIMARY KEY (${table.primaryKey.map(quoteIdentifier).join(", ")})`);
  }
  const suffix = [table.strict ? "STRICT" : "", table.withoutRowid ? "WITHOUT ROWID" : ""].filter(Boolean);
  return `CREATE TABLE ${quoteIdentifier(table.name)} (${columns.join(", ")})${suffix.length ? ` ${suffix.join(", ")}` : ""};`;
}

function quoteIdentifier(name) {
  return `"${name.replaceAll('"', '""')}"`;
}

function compareCodePoints(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}
