// The data surface every generated service runs on.
//
// The shape is deliberately SQLite-narrow: positional `?` parameters,
// `batch()` as the atomic unit, and no replica/sync concepts. A driver for D1,
// a local SQLite process or an HTTP SQL endpoint implements `SqlClient`.

import type { Result } from "./types.js";

/** Values the database returns from a query. */
export type Value = null | string | number | ArrayBuffer;

/** Values the wrapper accepts when binding; drivers normalise the rest. */
export type InValue = Value | boolean | bigint | Uint8Array | Date;

/** Parameters bind positionally (`?`) only. */
export type InArgs = Array<InValue>;

export type InStatement = { sql: string; args?: InArgs } | string;

export interface Row {
  length: number;
  [index: number]: Value;
  [name: string]: Value;
}

export interface ResultSet {
  columns: string[];
  rows: Row[];
  rowsAffected: number;
  lastInsertRowid: number | undefined;
  toJSON(): unknown;
}

export type SqlValue = InValue;
export type RowValue = Value;
export type RowObject = Record<string, RowValue>;

export interface SqlClient {
  execute(stmt: InStatement): Promise<Result<ResultSet>>;
  /**
   * Runs a batch as one SQL transaction: statements execute in order and the
   * whole batch aborts if one fails. This is the only atomic primitive.
   */
  batch(stmts: Array<InStatement>): Promise<Result<Array<ResultSet>>>;
  /** Runs a multi-statement SQL string through the driver's `exec()`. */
  executeMultiple(sql: string): Promise<Result<void>>;
  close(): void;
  readonly closed: boolean;
}

/** The previous name for `SqlClient`, kept for generated code that predates it. */
export type Client = SqlClient;

export interface RunResult {
  changes: number;
  /** Present for inserts when the driver reports the newly created rowid. */
  lastInsertRowid?: number;
}

export interface Executor {
  all<T = RowObject>(sql: string, args?: SqlValue[]): Promise<Result<T[]>>;
  get<T = RowObject>(sql: string, args?: SqlValue[]): Promise<Result<T | null>>;
  run(sql: string, args?: SqlValue[]): Promise<Result<RunResult>>;
  exec(sql: string): Promise<Result<void>>;
}
