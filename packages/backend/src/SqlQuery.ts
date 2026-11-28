// Typed `.sql` query contract and named-to-positional parameter binder.
//
// `@kerpa/sql-mapper` emits `SqlQuery` modules for `.sql` files at build and
// typecheck time; `Database.query()` and `Database.bind()` consume them.

import type { InStatement, RowObject, RunResult, SqlValue } from "./SqlTypes.js";

export type Cardinality = "many" | "one" | "maybeOne" | "exec";

export type Materialize<TRow, TCardinality extends Cardinality> = TCardinality extends "many"
  ? TRow[]
  : TCardinality extends "one"
    ? TRow
    : TCardinality extends "maybeOne"
      ? TRow | null
      : RunResult;

export interface SqlQuery<
  TParams = Record<string, SqlValue>,
  TRow = RowObject,
  TCardinality extends Cardinality = "many",
> {
  readonly sql: string;
  readonly paramNames: readonly string[];
  readonly cardinality: TCardinality;
  readonly _params?: TParams;
  readonly _row?: TRow;
}

/** A stable, safe-to-map failure in the SQL query/binding contract. */
export class SqlContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SqlContractError";
  }
}

export type SqlToken =
  | { kind: "word" | "quoted"; value: string }
  | { kind: "placeholder" | "positional" | "semicolon" | "symbol"; value: string };

export interface SqlAnalysis {
  readonly sql: string;
  readonly paramNames: readonly string[];
  readonly placeholders: readonly string[];
  readonly tokens: readonly SqlToken[];
}

export interface SqlAnalysisOptions {
  /** Low-level prepared statements use positional parameters. */
  allowPositional?: boolean;
  /** Migration scripts may contain multiple statements. */
  allowMultiple?: boolean;
}

/**
 * Scans SQL without interpreting quoted text or comments as syntax. Named
 * parameters are rewritten in the returned SQL; tokens let local-only callers
 * validate script-level policies without matching comments or string literals.
 */
export function analyseSql(sql: string, options: SqlAnalysisOptions = {}): SqlAnalysis {
  if (typeof sql !== "string") {
    throw new SqlContractError("SQL must be a string.");
  }

  const output: string[] = [];
  const tokens: SqlToken[] = [];
  const paramNames: string[] = [];
  const placeholders: string[] = [];
  const seen = new Set<string>();
  let offset = 0;

  while (offset < sql.length) {
    const char = sql[offset]!;

    if (/\s/.test(char)) {
      const start = offset;
      offset += 1;
      while (offset < sql.length && /\s/.test(sql[offset]!)) offset += 1;
      output.push(sql.slice(start, offset));
      continue;
    }

    if (char === "-" && sql[offset + 1] === "-") {
      const start = offset;
      offset += 2;
      while (offset < sql.length && sql[offset] !== "\n" && sql[offset] !== "\r") offset += 1;
      output.push(sql.slice(start, offset));
      continue;
    }

    if (char === "/" && sql[offset + 1] === "*") {
      const start = offset;
      offset += 2;
      while (offset < sql.length && !(sql[offset] === "*" && sql[offset + 1] === "/")) {
        offset += 1;
      }
      if (offset >= sql.length) {
        throw new SqlContractError("SQL contains an unterminated block comment.");
      }
      offset += 2;
      output.push(sql.slice(start, offset));
      continue;
    }

    if (char === "'" || char === '"' || char === "`" || char === "[") {
      const start = offset;
      const closing = char === "[" ? "]" : char;
      offset += 1;
      let closed = false;
      while (offset < sql.length) {
        if (sql[offset] === closing) {
          if (sql[offset + 1] === closing) {
            offset += 2;
            continue;
          }
          offset += 1;
          closed = true;
          break;
        }
        offset += 1;
      }
      if (!closed) {
        throw new SqlContractError("SQL contains an unterminated quoted value or identifier.");
      }
      const value = sql.slice(start, offset);
      tokens.push({ kind: "quoted", value });
      output.push(value);
      continue;
    }

    if (char === "?") {
      tokens.push({ kind: "positional", value: char });
      output.push(char);
      offset += 1;
      continue;
    }

    if ((char === ":" || char === "@" || char === "$") && isNameStart(sql[offset + 1])) {
      const start = offset + 1;
      offset = start + 1;
      while (offset < sql.length && isNamePart(sql[offset]!)) offset += 1;
      const name = sql.slice(start, offset);
      placeholders.push(name);
      if (!seen.has(name)) {
        seen.add(name);
        paramNames.push(name);
      }
      tokens.push({ kind: "placeholder", value: name });
      output.push("?");
      continue;
    }

    if (isNameStart(char)) {
      const start = offset;
      offset += 1;
      while (offset < sql.length && (isNamePart(sql[offset]!) || sql[offset] === "$")) {
        offset += 1;
      }
      const value = sql.slice(start, offset);
      tokens.push({ kind: "word", value });
      output.push(value);
      continue;
    }

    tokens.push({ kind: char === ";" ? "semicolon" : "symbol", value: char });
    output.push(char);
    offset += 1;
  }

  if (tokens.length === 0 || tokens.every((token) => token.kind === "semicolon")) {
    throw new SqlContractError("SQL must contain an executable statement.");
  }

  if (!options.allowPositional && tokens.some((token) => token.kind === "positional")) {
    throw new SqlContractError("Typed SQL queries do not support raw positional ? placeholders.");
  }

  if (!options.allowMultiple) {
    const semicolons = tokens.filter((token) => token.kind === "semicolon");
    const firstSemicolon = tokens.findIndex((token) => token.kind === "semicolon");
    if (semicolons.length > 1 || (firstSemicolon >= 0 && firstSemicolon < tokens.length - 1)) {
      throw new SqlContractError("SQL must contain exactly one statement; multiple statements are not allowed.");
    }
  }

  return { sql: output.join(""), paramNames, placeholders, tokens };
}

export class QueryBinder {
  static bind<P>(
    query: SqlQuery<P, unknown, Cardinality>,
    params: P,
  ): { sql: string; args: SqlValue[] } {
    if (!query || typeof query !== "object") {
      throw new SqlContractError("A typed SQL query object is required.");
    }

    const analysis = analyseSql(query.sql);
    if (!Array.isArray(query.paramNames) || query.paramNames.some((name) => typeof name !== "string")) {
      throw new SqlContractError("SQL query paramNames must be an array of names.");
    }
    if (
      query.paramNames.length !== analysis.paramNames.length ||
      query.paramNames.some((name, index) => name !== analysis.paramNames[index])
    ) {
      throw new SqlContractError("SQL query paramNames do not match the placeholders in the SQL.");
    }

    const record = plainParams(params);
    const expected = new Set(analysis.paramNames);
    for (const key of Reflect.ownKeys(record)) {
      if (typeof key !== "string" || !expected.has(key)) {
        throw new SqlContractError(`Unknown SQL parameter "${String(key)}".`);
      }
    }
    for (const name of analysis.paramNames) {
      if (!Object.prototype.hasOwnProperty.call(record, name)) {
        throw new SqlContractError(`Missing SQL parameter "${name}".`);
      }
    }

    const values = new Map<string, SqlValue>();
    for (const name of analysis.paramNames) {
      const value = record[name];
      assertSqlValue(value, name);
      values.set(name, value);
    }

    return {
      sql: analysis.sql,
      args: analysis.placeholders.map((name) => values.get(name)!),
    };
  }

  static toStatement<P>(query: SqlQuery<P, unknown, Cardinality>, params: P): InStatement {
    return QueryBinder.bind(query, params);
  }
}

export function assertSqlValue(value: unknown, name: string): asserts value is SqlValue {
  if (value === null || typeof value === "string" || typeof value === "bigint") return;
  if (typeof value === "number" && Number.isFinite(value)) return;
  if (typeof value === "boolean") return;
  if (value instanceof Date && Number.isFinite(value.getTime())) return;
  if (value instanceof Uint8Array) return;
  if (value instanceof ArrayBuffer) {
    try {
      void value.byteLength;
      return;
    } catch {
      // A detached ArrayBuffer is not a supported SQL value.
    }
  }
  throw new SqlContractError(`Unsupported SQL value for parameter "${name}".`);
}

function plainParams(params: unknown): Record<string, SqlValue> {
  if (params === null || typeof params !== "object" || Array.isArray(params)) {
    throw new SqlContractError("SQL parameters must be a plain, non-array object.");
  }
  let prototype: object | null;
  try {
    prototype = Object.getPrototypeOf(params) as object | null;
  } catch {
    throw new SqlContractError("SQL parameters must be a plain, non-array object.");
  }
  if (prototype !== Object.prototype && prototype !== null) {
    throw new SqlContractError("SQL parameters must be a plain, non-array object.");
  }
  return params as Record<string, SqlValue>;
}

function isNameStart(char: string | undefined): boolean {
  return char !== undefined && /[A-Za-z_]/.test(char);
}

function isNamePart(char: string): boolean {
  return /[A-Za-z0-9_]/.test(char);
}
