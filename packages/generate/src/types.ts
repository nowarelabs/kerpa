// The data the generator exchanges with a caller.
//
// Configuration, layout and results are plain interfaces; behaviour lives in
// the classes that resolve, build and write them. Keeping these shapes inert
// makes them safe to serialise and easy to compare in tests.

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
  /** Typed `.sql` queries discovered by `kerpa generate`. */
  queriesDir: string;
  /** One transport-neutral RPC adapter per table. */
  rpcDir: string;
  useCasesDir: string;
  /** Created-once capability use cases, one file per capability. */
  capabilityUseCaseDir: string;
  /** Created-once validators and mappers, one file per typed query. */
  queryPolicyDir: string;
  cellsDir: string;
  /** The generated registry and its stable project-owned entry point. */
  registryFile: string;
  registryIndexFile: string;
  /** The generated API facade and its stable project-owned entry point. */
  apiFile: string;
  apiIndexFile: string;
  /** The generated typed client and its stable project-owned entry point. */
  clientFile: string;
  clientIndexFile: string;
  /** The Worker entry that serves the RPC API. Created once, never overwritten. */
  serverEntryFile: string;
}

/**
 * One typed `.sql` query discovered by the CLI.
 *
 * `file` is project-relative and POSIX. `typeName` is the name
 * `@kerpa/sql-mapper` gave the declarations (`MutationsSaleInsert`, ...), so
 * generated use cases import the same `*Params`/`*Row` types the project sees.
 */
export interface QueryDescriptor {
  file: string;
  typeName: string;
  cardinality: "many" | "one" | "maybeOne" | "exec";
  /** Names the query binds, in first-appearance order. */
  params: readonly string[];
}

/** A TypeScript type exported by a project-relative module. */
export interface CapabilityTypeRef {
  /** Project-relative module, POSIX. */
  module: string;
  /** Exported type name. */
  name: string;
}

/** One method a capability exposes on its generated use case and RPC adapter. */
export interface CapabilityMethod {
  /** Method name, e.g. `decide`. */
  method: string;
  /** Exported domain function that owns policy, validation and SQL. */
  operation: string;
  /** Parameter names. Defaults to a single `input`. */
  args?: string[];
  /**
   * Whether the domain operation also receives the configured capability
   * runtime as its final argument. Defaults to `false`; set it for operations
   * that reach a cell or another runtime binding.
   */
  runtime?: boolean;
  /** The data inside `Result<T>`. */
  resultType: CapabilityTypeRef;
}

/** A project capability the generator should wire without a handwritten use case. */
export interface CapabilityDescriptor {
  /** PascalCase base name, `SaleCreate` -> `SaleCreateUseCase` / `SaleCreateRpc`. */
  name: string;
  /** The `GeneratedApi` getter. Defaults to camelCase `name`. */
  getter?: string;
  /** Project-relative module exporting the operations. */
  module: string;
  methods: CapabilityMethod[];
}

export interface GenerateConfig {
  /** The canonical schema that produced these files. */
  schema: Schema;
  layout?: Partial<ProjectLayout>;
  /** Bare specifier for the backend kernel. */
  backendImport?: string;
  /**
   * Dotted prefix the generated client puts before `table.operation`.
   * Empty by default, so a call is `"products.create"`.
   */
  clientPrefix?: string;
  /**
   * Project capabilities to wire as generated use cases and RPC adapters.
   * Domain modules own policy, validation and SQL.
   */
  capabilities?: CapabilityDescriptor[];
  /**
   * The runtime value generated capability use cases receive (for example a
   * Worker `env` and a cell locator). Omit for database-only capabilities.
   */
  capabilityRuntime?: CapabilityTypeRef;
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
  /**
   * Emit the project-owned `registry.ts` re-export. Defaults to `true`; a
   * project that imports `registry.generated.ts` directly can turn it off so
   * `src/services` holds only generated files.
   */
  emitRegistryIndex?: boolean;
  /** Replaces the generated-file header banner. */
  header?: string;
  /** Typed queries to wrap in generated use cases. */
  queries?: QueryDescriptor[];
}

export interface ResolvedConfig {
  schema: Schema;
  layout: ProjectLayout;
  backendImport: string;
  clientPrefix: string;
  normaliserTags: string[];
  normaliser: (table: TableSchema, column: ColumnSchema) => string | null;
  defaults: (table: TableSchema, column: ColumnSchema) => GeneratedStrategy | null;
  blockedWrites: Record<string, readonly string[]>;
  types: Record<string, Record<string, string>>;
  include?: string[];
  exclude: string[];
  emitRegistryIndex: boolean;
  header?: string;
  queries: QueryDescriptor[];
  capabilities: CapabilityDescriptor[];
  capabilityRuntime?: CapabilityTypeRef;
}

/** A file the generator proposes. Paths are project-relative and POSIX. */
export interface GeneratedFile {
  path: string;
  content: string;
  /**
   * `write` replaces the file on every run. `create` writes only when the file
   * is absent, so application-owned code survives regeneration.
   */
  mode?: "write" | "create";
}

export type FileStatus = "missing" | "stale" | "unchanged" | "created" | "updated" | "skipped";

export interface FileReport {
  path: string;
  status: FileStatus;
}

export interface ApplyOptions {
  /** Report only; fail when a generated file is missing or stale. */
  check?: boolean;
  /** Resolve statuses but do not touch the filesystem. */
  dryRun?: boolean;
}

export interface ApplyResult {
  root: string;
  files: GeneratedFile[];
  reports: FileReport[];
  written: string[];
  unchanged: string[];
  skipped: string[];
  missing: string[];
  stale: string[];
  /** False only in check mode when something is missing or stale. */
  ok: boolean;
}
