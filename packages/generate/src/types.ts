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
  /** Schema-derived field rules and per-table validators. */
  validationFile: string;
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
  /** Created-once mutation use cases. */
  mutationDir: string;
  cellsDir: string;
  /** Generated server read models. */
  datasetsDir: string;
  /** Created-once screens and their templates. */
  screensDir: string;
  /** Created-once operational screens and their templates. */
  opsScreensDir: string;
  /** Internationalization message catalogs. */
  i18nDir: string;
  /** The generated service worker. */
  serviceWorkerFile: string;
  /** The generated web app manifest. */
  manifestFile: string;
  /** Generated client path router. */
  routerFile: string;
  /** Generated test scaffolds. */
  testsDir: string;
  /** Generated deployment recipes and documentation. */
  deployDir: string;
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

/** A field rule the schema cannot express, keyed by table and column. */
export interface ValidationRule {
  type?: "string" | "number" | "integer" | "boolean" | "blob" | "json" | "unknown";
  nullable?: boolean;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  pattern?: string;
  enum?: readonly (string | number | boolean | null)[];
}

export interface ScopeConfig {
  /** The column that carries the tenant/store scope, e.g. `store_id`. */
  column: string;
  /** TypeScript type of the scope value. Defaults to `string`. */
  type?: "string" | "number";
  /** Tables that are scoped. Defaults to every table with `column`. */
  tables?: string[];
  /** Refuse unscoped reads and writes. Defaults to `true`. */
  required?: boolean;
}

export interface DatasetSourceConfig {
  /** Property name on the generated document. */
  key: string;
  table: string;
  columns?: string[];
  where?: Record<string, string | number | boolean | null>;
  scopeColumn?: string;
  orderBy?: string;
  direction?: "asc" | "desc";
  limit?: number;
  single?: boolean;
}

export interface DatasetDescriptor {
  /** PascalCase base name, `StoreDataset` -> `StoreDatasetDocument`. */
  name: string;
  /** Client getter. Defaults to camelCase `name`. */
  getter?: string;
  /** The column scoped sources are filtered by. */
  scopeColumn?: string;
  sources: DatasetSourceConfig[];
}

export interface SyncDescriptor {
  /** Cell and module base name. Defaults to `sync`. */
  name?: string;
  /** Outbox table. Defaults to `outbox_events`. */
  outboxTable?: string;
  /** Cursor table. Defaults to `sync_cursors`. */
  cursorTable?: string;
  /** Archive marker table. Defaults to `sync_archive`. */
  archiveTable?: string;
  /** Default peer. Defaults to `default`. */
  peer?: string;
  /** Scope column used by the generated SQL store. Defaults to `scope`. */
  scopeColumn?: string;
}

export interface ScreenDescriptor {
  /** Table to render. */
  table: string;
  /** PascalCase screen base name. Defaults to `<Table>Screen`. */
  name?: string;
  /** Route path. Defaults to `/<table>`. */
  path?: string;
  title?: string;
  mode?: "crud" | "list" | "detail" | "form";
}

/** One generated operational screen. */
export type OpsScreen = "migrations" | "sync" | "backups" | "errors";

export interface OpsScreenConfig {
  /** Which operational screens to emit. Defaults to all of them. */
  screens?: OpsScreen[];
  /** Route base for the screens. Defaults to `/ops`. */
  basePath?: string;
  /** Client method that returns the operations summary. Defaults to `ops`. */
  getter?: string;
}

/** Offline/PWA assets: a service worker and a web app manifest. */
export interface PwaConfig {
  /** Application name in the install prompt. Defaults to `Kerpa App`. */
  name?: string;
  /** Short name on the home screen. Defaults to `name`. */
  shortName?: string;
  /** Manifest `theme_color`. Defaults to `#18181b`. */
  themeColor?: string;
  /** Manifest `background_color`. Defaults to `#ffffff`. */
  backgroundColor?: string;
  /** Manifest `start_url`. Defaults to `/`. */
  startUrl?: string;
  /** Manifest `display` mode. Defaults to `standalone`. */
  display?: "standalone" | "fullscreen" | "minimal-ui" | "browser";
  /** Cache storage prefix for the generated service worker. Defaults to `kerpa`. */
  cacheName?: string;
}

/** Internationalization catalogs. */
export interface I18nConfig {
  /** Locales to scaffold, most specific first. Defaults to `["en"]`. */
  locales?: string[];
  /** The locale `t()` falls back to. Defaults to the first locale. */
  fallback?: string;
}

export interface WorkerRouteConfig {
  path: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "ANY";
  /** Module exporting the handler, project-relative. */
  handler?: string;
  /** Exported function name. Defaults to `handle`. */
  exportName?: string;
}

export interface WorkerConfig {
  /** Extra routes the generated Worker dispatches before `/api`. */
  routes?: WorkerRouteConfig[];
  /** Scheduled handlers. Each names a module and export. */
  scheduled?: Array<{ module: string; exportName?: string; cron?: string }>;
  /** Cell classes the Worker re-exports. */
  cells?: Array<{ className: string; module: string }>;
  /** Close the database after a non-WebSocket request. Defaults to true. */
  closeDatabase?: boolean;
  /** Add CORS headers to `/api` responses. Defaults to false. */
  cors?: boolean;
  /** Resolve a scope from the request. Defaults to no scope. */
  scope?: { module: string; exportName?: string };
}

export interface TestConfig {
  /** Emit test scaffolds during `kerpa generate`. Defaults to false. */
  enabled?: boolean;
  /** Generate table-service tests. Defaults to true. */
  tables?: boolean;
  /** Generate client/router tests. Defaults to true. */
  client?: boolean;
}

export interface DeploymentConfig {
  /** Recipes to emit. Defaults to `["cloudflare", "workerd", "docker"]`. */
  targets?: Array<"cloudflare" | "workerd" | "docker" | "nix" | "systemd">;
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
  /** Tenant/store scoping applied to generated services and clients. */
  scoping?: ScopeConfig;
  /** Field rules beyond what the schema expresses, keyed by table. */
  validators?: Record<string, Record<string, ValidationRule>>;
  /** Declarative server read models. */
  datasets?: DatasetDescriptor[];
  /** Outbox/cursor sync cell. */
  sync?: SyncDescriptor;
  /** Generated CRUD screens. */
  screens?: ScreenDescriptor[];
  /** Generated operational screens. */
  opsScreens?: OpsScreenConfig;
  /** Offline service worker and web app manifest. */
  pwa?: PwaConfig;
  /** Internationalization catalogs. */
  i18n?: I18nConfig;
  /** Production Worker composition. */
  worker?: WorkerConfig;
  /** Generated test scaffolds. */
  tests?: TestConfig;
  /** Generated deployment recipes. */
  deployment?: DeploymentConfig;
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
  scoping?: ScopeConfig;
  validators: Record<string, Record<string, ValidationRule>>;
  datasets: DatasetDescriptor[];
  sync?: SyncDescriptor;
  screens: ScreenDescriptor[];
  opsScreens?: OpsScreenConfig;
  pwa?: PwaConfig;
  i18n?: I18nConfig;
  worker?: WorkerConfig;
  tests: Required<TestConfig>;
  deployment: Required<DeploymentConfig>;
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
