// Where the CLI finds a schema.
//
// Three sources, in priority order:
//
//   1. a committed `schema.json` (the reviewed, generated form);
//   2. a SQLite database (the accurate form);
//   3. migration SQL files (the portable form).
//
// `kerpa db schema` always rebuilds from the database or the SQL, so the
// committed file cannot silently become its own source of truth.

import { readFile, readdir, stat } from "node:fs/promises";
import { resolve } from "node:path";

import {
  DdlReader,
  JsonReader,
  SchemaFingerprint,
  SqliteFileReader,
  type Schema,
} from "@kerpa/schema";

import type { ProjectContext } from "./context.js";
import type { SchemaSourceConfig } from "./project-config.js";

export const DEFAULT_SCHEMA_JSON = "src/db/schema.json";
export const DEFAULT_MIGRATIONS = "src/db/migrations";

export interface SchemaWithSource {
  schema: Schema;
  source: string;
}

export interface SchemaOptions {
  /** Read this committed JSON instead of the configured path. */
  json?: string;
  /** Prefer a committed schema when one exists. */
  preferCommitted?: boolean;
}

/** Reads the committed schema, or null when the project has none. */
export async function readCommittedSchema(
  context: ProjectContext,
  config: SchemaSourceConfig = {},
  override?: string,
): Promise<SchemaWithSource | null> {
  const path = override ?? config.json ?? DEFAULT_SCHEMA_JSON;
  const absolute = resolve(context.root, path);

  try {
    const schema = await new JsonReader(await readFile(absolute, "utf8")).read();
    return { schema, source: path };
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null;
    throw error;
  }
}

/** Rebuilds the schema from the database or the migrations. */
export async function readSchemaFromSource(
  context: ProjectContext,
  config: SchemaSourceConfig = {},
): Promise<SchemaWithSource> {
  if (config.database !== undefined) {
    const absolute = resolve(context.root, config.database);
    return {
      schema: await new SqliteFileReader(absolute).read(),
      source: config.database,
    };
  }

  const entries = config.sql ?? [DEFAULT_MIGRATIONS];
  const files = await collectSql(context, entries);

  if (files.length === 0) {
    throw new Error(
      `No schema source found. Set schema.database or schema.sql in kerpa.config.ts, or create ${DEFAULT_MIGRATIONS}.`,
    );
  }

  return {
    schema: await DdlReader.fromFiles(files).read(),
    source: files.map((file) => file.name).join(", "),
  };
}

/** The schema a generator or check should use. */
export async function loadSchema(
  context: ProjectContext,
  config: SchemaSourceConfig = {},
  options: SchemaOptions = {},
): Promise<SchemaWithSource> {
  if (options.preferCommitted !== false) {
    const committed = await readCommittedSchema(context, config, options.json);
    if (committed !== null) return committed;
  }

  return readSchemaFromSource(context, config);
}

/** The canonical JSON for a schema, ready to write or compare. */
export function canonicalSchemaFile(schema: Schema): string {
  return SchemaFingerprint.toJson(schema);
}

async function collectSql(
  context: ProjectContext,
  entries: string[],
): Promise<Array<{ name: string; sql: string }>> {
  const files: string[] = [];

  for (const entry of entries) {
    const absolute = resolve(context.root, entry);
    const info = await stat(absolute).catch(() => null);

    if (info === null) {
      throw new Error(`Schema source ${entry} does not exist.`);
    }

    if (info.isDirectory()) {
      const names = (await readdir(absolute)).filter((name) => name.endsWith(".sql")).sort();
      if (names.length === 0) {
        throw new Error(`Schema source directory ${entry} contains no .sql files.`);
      }
      files.push(...names.map((name) => `${absolute}/${name}`));
    } else {
      files.push(absolute);
    }
  }

  return Promise.all(
    files.map(async (file) => ({
      name: file,
      sql: await readFile(file, "utf8"),
    })),
  );
}

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: unknown }).code)
    : undefined;
}
