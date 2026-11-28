// Canonical schema model.
//
// The model is transport-neutral and JSON-serialisable. A committed
// `schema.json` is the generator's source of truth; the derived TypeScript
// module and the relation module are checked against it.

export type SqlAffinity = "integer" | "text" | "real" | "blob" | "numeric" | "any";

export interface GeneratedColumnSchema {
  expression: string;
  stored: boolean;
}

export interface ColumnSchema {
  name: string;
  /** The declared type, normalized for canonical schema output. */
  type: string;
  affinity: SqlAffinity;
  nullable: boolean;
  primaryKey: boolean;
  /** The SQL default expression, or null when the column has none. */
  default: string | null;
  autoIncrement: boolean;
  generated: GeneratedColumnSchema | null;
}

export interface ForeignKeySchema {
  columns: string[];
  table: string;
  toColumns: string[];
  onDelete: string | null;
  onUpdate: string | null;
  deferred: boolean;
  initiallyDeferred?: boolean;
}

export interface IndexSchema {
  name: string;
  columns: string[];
  unique: boolean;
  partial: boolean;
  /** Original CREATE INDEX statement, retaining expressions and WHERE predicates. */
  sql?: string;
}

export interface TableSchema {
  name: string;
  columns: ColumnSchema[];
  primaryKey: string[];
  foreignKeys: ForeignKeySchema[];
  /** Table-level and inline UNIQUE constraints. */
  uniques: string[][];
  /** Explicit indexes, excluding the primary key and UNIQUE constraints. */
  indexes: IndexSchema[];
  strict: boolean;
  withoutRowid: boolean;
}

export interface ViewSchema {
  name: string;
  /** Complete CREATE VIEW statement without its trailing semicolon. */
  sql: string;
}

export interface SchemaBody {
  tables: TableSchema[];
  views?: ViewSchema[];
}

export interface Schema extends SchemaBody {
  /** Stable hash of the canonical body. */
  fingerprint: string;
}

export class SchemaError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "SchemaError";
    this.code = code;
  }
}

/** Finds tables and columns by name. */
export class SchemaLookup {
  static table(schema: SchemaBody, name: string): TableSchema | undefined {
    return schema.tables.find((table) => table.name === name);
  }

  static column(table: TableSchema, name: string): ColumnSchema | undefined {
    return table.columns.find((column) => column.name === name);
  }
}
