// Convention-over-configuration local SQLite discovery and factory.

import { mkdir, readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { Database } from "./Database.js";
import { LocalSqliteClient } from "./LocalSqliteClient.js";
import { Migrator, type MigrationFile } from "./Migrator.js";

export interface OpenDatabaseOptions {
  root?: string;
  file?: string;
  migrations?: string;
}

export async function openDatabase(options: OpenDatabaseOptions = {}): Promise<Database> {
  const root = resolve(options.root ?? process.cwd());
  const file = options.file ?? ".kerpa/db.sqlite3";
  const path = file === ":memory:" ? file : resolve(root, file);
  const migrationsDirectory = resolve(root, options.migrations ?? "src/db/migrations");
  const migrations = await discoverMigrations(migrationsDirectory);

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

async function discoverMigrations(directory: string): Promise<MigrationFile[]> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }

  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort(compareCodePoints);
  return Promise.all(
    files.map(async (name) => ({
      name,
      sql: await readFile(resolve(directory, name), "utf8"),
    })),
  );
}

function compareCodePoints(left: string, right: string): number {
  const leftPoints = Array.from(left);
  const rightPoints = Array.from(right);
  const length = Math.min(leftPoints.length, rightPoints.length);
  for (let index = 0; index < length; index += 1) {
    const leftPoint = leftPoints[index]!.codePointAt(0)!;
    const rightPoint = rightPoints[index]!.codePointAt(0)!;
    if (leftPoint !== rightPoint) return leftPoint - rightPoint;
  }
  return leftPoints.length - rightPoints.length;
}
