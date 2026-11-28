export type SqlCardinality = "many" | "one" | "maybeOne" | "exec";

export interface SqlDiagnostic {
  file: string;
  start: number;
  length: number;
  line: number;
  column: number;
  code: number;
  severity: "error" | "warning";
  messageText: string;
}

export interface SqlResultColumn {
  name: string;
  type: string;
  start: number;
}

export interface SqlColumnMetadata {
  column: string | null;
  database: string | null;
  name: string;
  table: string | null;
  type: string | null;
}

export interface SqlParseOptions {
  fileName?: string;
  typeName?: string;
  schema?: SchemaContext;
}

export declare class SqlFile {
  readonly fileName: string;
  readonly typeName: string | undefined;
  readonly source: string;
  readonly sql: string;
  readonly preparedSql: string;
  readonly paramNames: readonly string[];
  readonly paramTypes: ReadonlyMap<string, string>;
  readonly columns: readonly SqlResultColumn[];
  readonly cardinality: SqlCardinality;
  readonly diagnostics: readonly SqlDiagnostic[];
  static parse(content: string, options?: SqlParseOptions): Promise<SqlFile>;
  toJSON(): Record<string, unknown>;
}

export interface SqlDiscoverOptions {
  root?: string;
  queriesDir?: string;
  migrationsDir?: string;
  schemaFile?: string;
  sql?: string[];
  database?: string;
}

export declare class Queries {
  readonly root: string;
  readonly queriesDir: string;
  readonly context: SchemaContext | null;
  static discover(options?: SqlDiscoverOptions): Promise<Queries>;
  queries(): SqlFile[];
  get(fileName: string): SqlFile | undefined;
  check(): SqlDiagnostic[];
  close(): void;
}

export declare class SchemaContext {
  static load(options?: Omit<SqlDiscoverOptions, "queriesDir">): Promise<SchemaContext>;
  prepare(sql: string): SqlColumnMetadata[];
  column(
    table: string,
    column: string,
  ): { name: string; type: string; nullable: boolean } | undefined;
  columnNames(
    name: string,
  ): Array<{ table: string; column: { name: string; type: string; nullable: boolean } }>;
  close(): void;
}

export declare const DEFAULT_QUERIES_DIR: "src/db/queries";
export declare const DEFAULT_MIGRATIONS_DIR: "src/db/migrations";
export declare const DEFAULT_SCHEMA_FILE: "src/db/schema.json";

export declare function queryTypeName(fileName: string, queriesDir?: string): string;
export declare function moduleSource(query: SqlFile): string;
export declare function runtimeSource(query: SqlFile): string;
export declare function ambientSource(queries: readonly SqlFile[], root: string): string;

export { SqlMapper } from "./mapper.js";
