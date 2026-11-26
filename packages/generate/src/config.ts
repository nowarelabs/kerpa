// What the generator is allowed to decide, and what the application decides.
//
// The schema fixes names and shapes. The application fixes policy: which
// normaliser tag a column gets, which columns the planner fills in, and which
// tables generic CRUD must not write. Defaults are deliberately conservative so
// a project can generate once and then tune one function.

import { camel } from "./naming.js";
import type { ColumnSchema, Schema, TableSchema } from "@kerpa/schema";

/** A value the planner can generate when the caller omits a column. */
export type GeneratedStrategy = "ulid" | "now";

export interface ProjectLayout {
  /** The canonical schema module. */
  schemaFile: string;
  /** The relation graph module. */
  relationsFile: string;
  /** The configured planner module generated services import. */
  plannerFile: string;
  /** Normaliser implementations, created once and then owned by the project. */
  normalisersFile: string;
  /** One directory per table. */
  servicesDir: string;
  /** One transport-neutral RPC adapter per table. */
  rpcDir: string;
  useCasesDir: string;
  cellsDir: string;
  /** The generated registry and its stable project-owned entry point. */
  registryFile: string;
  registryIndexFile: string;
  /** The generated API facade and its stable project-owned entry point. */
  apiFile: string;
  apiIndexFile: string;
}

export const DEFAULT_LAYOUT: ProjectLayout = {
  schemaFile: "src/db/schema.generated.ts",
  relationsFile: "src/db/relations.generated.ts",
  plannerFile: "src/db/planner.generated.ts",
  normalisersFile: "src/db/normalisers.ts",
  servicesDir: "src/services",
  rpcDir: "src/rpcs",
  useCasesDir: "src/use_cases",
  cellsDir: "src/cells",
  registryFile: "src/services/registry.generated.ts",
  registryIndexFile: "src/services/registry.ts",
  apiFile: "src/api.generated.ts",
  apiIndexFile: "src/api.ts",
};

export interface GenerateConfig {
  /** The canonical schema that produced these files. */
  schema: Schema;
  layout?: Partial<ProjectLayout>;
  /** Bare specifier for the backend kernel. */
  backendImport?: string;
  /**
   * Tags the application registers in `normalisers.ts`. Inference never emits
   * a tag outside this set, so generated metadata cannot name an unregistered
   * normaliser.
   */
  normaliserTags?: string[];
  /** Replaces inference entirely. Return `null` for "no normaliser". */
  normaliser?: (table: TableSchema, column: ColumnSchema) => string | null | undefined;
  /** Replaces default inference entirely. `null` means "the database fills it". */
  defaults?: (table: TableSchema, column: ColumnSchema) => GeneratedStrategy | null | undefined;
  /** Operations generic CRUD must refuse for a table. */
  blockedWrites?: Record<string, readonly string[]>;
  /** `table -> column -> TypeScript type`, used instead of affinity mapping. */
  types?: Record<string, Record<string, string>>;
  /** When present, only these tables are generated. */
  include?: string[];
  /** Tables that never get generated modules. */
  exclude?: string[];
  /** Replaces the generated-file header banner. */
  header?: string;
}

export interface ResolvedConfig {
  schema: Schema;
  layout: ProjectLayout;
  backendImport: string;
  normaliserTags: string[];
  normaliser: (table: TableSchema, column: ColumnSchema) => string | null;
  defaults: (table: TableSchema, column: ColumnSchema) => GeneratedStrategy | null;
  blockedWrites: Record<string, readonly string[]>;
  types: Record<string, Record<string, string>>;
  include?: string[];
  exclude: string[];
  header?: string;
}

export class GenerateError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "GenerateError";
    this.code = code;
  }
}

const DEFAULT_TAGS = ["text", "email", "sku", "phone"];

export function resolveConfig(config: GenerateConfig): ResolvedConfig {
  if (!config.schema || !Array.isArray(config.schema.tables)) {
    throw new GenerateError("INVALID_CONFIG", "GenerateConfig.schema must be a canonical Schema.");
  }

  const known = new Set(config.schema.tables.map((table) => table.name));
  for (const table of Object.keys(config.blockedWrites ?? {})) {
    if (!known.has(table)) {
      throw new GenerateError(
        "UNKNOWN_TABLE",
        `blockedWrites names ${table}, which is not in the schema.`,
      );
    }
  }
  for (const table of config.include ?? []) {
    if (!known.has(table)) {
      throw new GenerateError(
        "UNKNOWN_TABLE",
        `include names ${table}, which is not in the schema.`,
      );
    }
  }
  for (const table of config.exclude ?? []) {
    if (!known.has(table)) {
      throw new GenerateError(
        "UNKNOWN_TABLE",
        `exclude names ${table}, which is not in the schema.`,
      );
    }
  }

  const layout = { ...DEFAULT_LAYOUT, ...config.layout };
  for (const [key, value] of Object.entries(layout)) {
    if (typeof value !== "string" || value.trim() === "") {
      throw new GenerateError("INVALID_LAYOUT", `layout.${key} must be a non-empty path.`);
    }
  }

  const tags = [...(config.normaliserTags ?? DEFAULT_TAGS)].sort();
  const normaliser = config.normaliser ?? ((table, column) => inferNormaliser(tags, table, column));
  const defaults = config.defaults ?? inferDefault;

  return {
    schema: config.schema,
    layout,
    backendImport: config.backendImport ?? "@kerpa/backend",
    normaliserTags: tags,
    normaliser: (table, column) => normaliser(table, column) ?? null,
    defaults: (table, column) => defaults(table, column) ?? null,
    blockedWrites: config.blockedWrites ?? {},
    types: config.types ?? {},
    include: config.include,
    exclude: config.exclude ?? [],
    header: config.header,
  };
}

/** Tables the generator emits, in schema order (already alphabetical). */
export function includedTables(config: ResolvedConfig): TableSchema[] {
  return config.schema.tables.filter((table) => {
    if (config.exclude.includes(table.name)) return false;
    if (config.include !== undefined && !config.include.includes(table.name)) return false;
    return true;
  });
}

/**
 * The default tag rule: ids stay untouched, phone/email/sku columns get the
 * matching tag when the application registered it, and every other text column
 * gets `text`.
 */
export function inferNormaliser(
  tags: string[],
  table: TableSchema,
  column: ColumnSchema,
): string | null {
  if (column.affinity !== "text") return null;
  if (column.primaryKey || column.name === "id") return null;

  if (/phone|msisdn/i.test(column.name)) return tags.includes("phone") ? "phone" : null;
  if (/email/i.test(column.name)) return tags.includes("email") ? "email" : null;
  if (column.name === "sku") return tags.includes("sku") ? "sku" : null;
  return tags.includes("text") ? "text" : null;
}

/**
 * The default strategy rule mirrors the conventions every Kerpa project uses:
 * a text `id` primary key is a ULID, `created_at`/`updated_at` default to the
 * current epoch in milliseconds, and a column with a SQL default is left to the
 * database.
 */
export function inferDefault(table: TableSchema, column: ColumnSchema): GeneratedStrategy | null {
  if (column.default !== null) return null;

  if (column.primaryKey && table.primaryKey.length === 1 && column.name === "id") {
    if (column.affinity === "text") return "ulid";
    if (column.affinity === "integer" && column.autoIncrement) return null;
  }

  if (
    (column.name === "created_at" || column.name === "updated_at") &&
    (column.affinity === "integer" || column.affinity === "numeric")
  ) {
    return "now";
  }

  return null;
}

/** The API getter for a table, kept away from names a class cannot expose. */
export function apiGetter(tableName: string): string {
  const name = camel(tableName);
  if (name === "constructor" || name === "__proto__" || name === "prototype") {
    return `${name}Table`;
  }
  return name;
}
