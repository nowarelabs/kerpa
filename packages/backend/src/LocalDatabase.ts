import { mkdir, readFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";

import { JsonReader, readSqlFiles, schemaDdl } from "@kerpa/schema";

import { Database } from "./Database.js";
import { LocalSqliteClient } from "./LocalSqliteClient.js";
import { Migrator, type MigrationFile } from "./Migrator.js";

export interface OpenDatabaseOptions {
  root?: string;
  file?: string;
  migrations?: string | string[];
  schemaFile?: string;
}

export async function openDatabase(options: OpenDatabaseOptions = {}): Promise<Database> {
  const root = resolve(options.root ?? process.cwd());
  const file = options.file ?? ".kerpa/db.sqlite3";
  const path = file === ":memory:" ? file : resolve(root, file);
  const configuredMigrations = options.migrations !== undefined;
  const entries =
    typeof options.migrations === "string"
      ? [options.migrations]
      : (options.migrations ?? ["src/db/migrations"]);
  const sources = await readSqlFiles(root, entries, {
    allowMissing: !configuredMigrations,
    allowEmpty: !configuredMigrations,
  });
  const migrations: MigrationFile[] = sources.map((source) => ({
    name: basename(source.name),
    sql: source.sql,
  }));

  if (path !== ":memory:") await mkdir(dirname(path), { recursive: true });
  const client = new LocalSqliteClient(path);
  try {
    const database = new Database(client);
    const applied = await new Migrator(client).apply(migrations);
    if (!applied.ok) {
      const error = new Error(applied.problem.detail, { cause: applied.problem });
      error.name = "DatabaseMigrationError";
      throw error;
    }
    if (migrations.length === 0) await bootstrapSchema(database, root, options.schemaFile);
    return database;
  } catch (error) {
    try {
      client.close();
    } catch {
      // Preserve the discovery/open/migration failure.
    }
    throw error;
  }
}

async function bootstrapSchema(
  database: Database,
  root: string,
  schemaFile = "src/db/schema.json",
): Promise<void> {
  const existing = await database.all<{ name: string }>(
    `SELECT name FROM sqlite_master
     WHERE type IN ('table', 'view')
       AND name NOT LIKE 'sqlite_%'
       AND name NOT GLOB '_kerpa_*'`,
  );
  if (!existing.ok) throw new Error(existing.problem.detail, { cause: existing.problem });
  if (existing.value.length > 0) return;

  const text = await readFile(resolve(root, schemaFile), "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    },
  );
  if (text === null) return;

  const schema = await new JsonReader(text).read();
  const result = await database.client.batch(schemaDdl(schema).map((sql) => ({ sql, args: [] })));
  if (!result.ok) throw new Error(result.problem.detail, { cause: result.problem });
}
