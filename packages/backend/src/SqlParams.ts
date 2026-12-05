// Parameter helpers for the HTTP transport.
//
// `QueryBinder` binds the scalar values a database understands. The HTTP
// transport cannot send an array or a plain object, so those become JSON text;
// that is the contract a schema column typed as JSON expects.

import { QueryBinder, type Cardinality, type SqlQuery } from "./SqlQuery.js";
import {
  type InValue,
  type ResultSet,
  type RowObject,
  type SqlValue,
} from "./SqlTypes.js";

export type JsonSqlValue = InValue | readonly unknown[] | Record<string, unknown>;

/**
 * Binds a named-parameter query into a positional statement.
 *
 * Reads `q.paramNames` in order, so the argument list can never drift from the
 * SQL text, and serialises arrays/plain objects as JSON. A missing parameter is
 * a programmer error and throws; `Database.attempt` (or `Database.batch`) turns
 * it into a problem document.
 */
export interface BoundStatement {
  sql: string;
  args: SqlValue[];
}

export function bindQuery<P, Row, C extends Cardinality>(
  q: SqlQuery<P, Row, C>,
  params: P,
): BoundStatement {
  const values = params as Record<string, JsonSqlValue | undefined>;
  const serialised: Record<string, InValue> = {};
  for (const name of q.paramNames) {
    const value = values[name];
    if (value === undefined) {
      throw new Error(`missing parameter "${name}" for query`);
    }
    serialised[name] = serialiseSqlParam(value);
  }
  return QueryBinder.bind(q, serialised as P);
}

/** The database binds text, numbers, blobs and null; other values become JSON text. */
export function serialiseSqlParam(value: JsonSqlValue): InValue {
  if (typeof value !== "object" || value === null) return value;
  if (value instanceof Date || value instanceof Uint8Array || value instanceof ArrayBuffer) {
    return value;
  }
  return JSON.stringify(value);
}

/**
 * The first row of one statement in a batch result, decoded the same way
 * `get()` decodes a single result. Null means the statement matched no row —
 * which, for an `update` or `insert ... returning`, is information the caller
 * has to act on rather than an error.
 */
export function firstRow<T = RowObject>(set: ResultSet): T | null {
  const row = set.rows[0];
  if (row === undefined) return null;
  const object: RowObject = {};
  for (let i = 0; i < set.columns.length; i++) {
    object[set.columns[i]!] = row[i] ?? null;
  }
  return object as T;
}
