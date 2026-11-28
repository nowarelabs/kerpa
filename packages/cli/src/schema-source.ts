import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import {
  DdlReader,
  JsonReader,
  SchemaFingerprint,
  SqliteFileReader,
  readSqlFiles,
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
  /** Read this committed JSON instead of the configured source. */
  json?: string;
}

export class SchemaSourceError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "COMMITTED_NOT_FOUND",
    message: string,
  ) {
    super(message);
    this.name = "SchemaSourceError";
  }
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

/** Rebuilds the schema from the database or the SQL sources. */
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

  const useDefaults = config.sql === undefined;
  const files = await readSqlFiles(context.root, config.sql ?? [DEFAULT_MIGRATIONS], {
    allowMissing: useDefaults,
    allowEmpty: useDefaults,
  });

  if (files.length === 0) {
    throw new SchemaSourceError(
      "NOT_FOUND",
      `No schema source found. Set schema.database or schema.sql in kerpa.config.ts, or create ${DEFAULT_MIGRATIONS}.`,
    );
  }

  return {
    schema: await DdlReader.fromFiles(files).read(),
    source: files.map((file) => file.name).join(", "),
  };
}

/** Uses the configured source, falling back to committed JSON when no SQL source exists. */
export async function loadSchema(
  context: ProjectContext,
  config: SchemaSourceConfig = {},
  options: SchemaOptions = {},
): Promise<SchemaWithSource> {
  if (options.json !== undefined) {
    const committed = await readCommittedSchema(context, config, options.json);
    if (committed === null) {
      throw new SchemaSourceError(
        "COMMITTED_NOT_FOUND",
        `Committed schema ${options.json} was not found.`,
      );
    }
    return committed;
  }

  try {
    return await readSchemaFromSource(context, config);
  } catch (error) {
    if (!(error instanceof SchemaSourceError) || error.code !== "NOT_FOUND") throw error;
    const committed = await readCommittedSchema(context, config);
    if (committed !== null) return committed;
    throw error;
  }
}

/** The canonical JSON for a schema, ready to write or compare. */
export function canonicalSchemaFile(schema: Schema): string {
  return SchemaFingerprint.toJson(schema);
}

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: unknown }).code)
    : undefined;
}
