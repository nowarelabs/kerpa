// Metadata the generated table modules carry.
//
// `TableMeta` is data, not behaviour: the SQL planner reads it, and a
// normaliser is named by a tag rather than stored as a function. That keeps
// generated modules diffable and lets the application own the registry.

/** A value the planner generates when the caller omits a column. */
export type GeneratedValue = "ulid" | "now";

/** How a column's TypeScript value is stored in SQLite. */
export type ColumnCodec = "json" | "boolean";

export interface TableMeta {
  name: string;
  primaryKey: string[];
  columns: string[];
  nullable: string[];
  /** Columns SQLite fills when an insert omits them. */
  databaseDefaults: string[];
  /** Computed columns, which are readable but never writable. */
  generated: string[];
  /** Columns accepted by create, update and upsert input. */
  writable: string[];
  /**
   * Columns filled in by create/upsert when the caller omits them. Generated
   * values seed inserts only; an upsert never overwrites an existing row's
   * `created_at`.
   */
  defaults: Record<string, GeneratedValue>;
  /**
   * Column -> normaliser tag. The planner applies these before binding a
   * create, update, upsert or equality filter, so every writer and lookup
   * agrees on the stored form.
   */
  normalisers?: Record<string, string>;
  /**
   * Column -> storage codec. The planner encodes values before binding and
   * generated services decode rows before returning them.
   */
  codecs?: Record<string, ColumnCodec>;
  /**
   * Column touched with the current clock on every update and upsert. Usually
   * `updated_at`.
   */
  updatedAt?: string;
  /**
   * The column that carries the tenant/store scope. When present, generated
   * services pin it on writes and add it to every read they issue.
   */
  scope?: string;
}

export interface QueryInput<Row> {
  where?: Partial<Row>;
  orderBy?: (keyof Row & string) | { column: keyof Row & string; direction?: "asc" | "desc" };
  limit?: number;
  offset?: number;
}

export interface Page<Row> {
  rows: Row[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}
