import { Guard } from "./Guard.js";
import { Results } from "./Results.js";
import { analyseSql, assertSqlValue, SqlContractError } from "./SqlQuery.js";
import type { InStatement, ResultSet, Row, SqlClient, Value } from "./SqlTypes.js";
import type { Result } from "./types.js";

export type D1Input = null | boolean | number | string | ArrayBuffer | Uint8Array;

export interface D1ResultLike {
  success: boolean;
  meta: {
    changes?: number;
    last_row_id?: number;
  };
  results?: unknown[] | null;
}

export interface D1PreparedStatementLike {
  bind(...values: D1Input[]): D1PreparedStatementLike;
  run(): Promise<D1ResultLike>;
}

export interface D1SessionLike {
  prepare(sql: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<D1ResultLike[]>;
}

export interface D1DatabaseLike extends D1SessionLike {
  exec(sql: string): Promise<unknown>;
  withSession?(constraint?: "first-primary" | "first-unconstrained"): D1SessionLike;
}

export interface D1SqlClientOptions {
  guard?: Guard;
  /** Use a D1 session when count and page reads must observe sequential state. */
  session?: "first-primary" | "first-unconstrained";
}

export class D1SqlClient implements SqlClient {
  readonly #database: D1DatabaseLike;
  readonly #session: D1SessionLike | undefined;
  readonly #guard: Guard;
  #closed = false;

  constructor(database: D1DatabaseLike, options: D1SqlClientOptions = {}) {
    this.#database = database;
    this.#guard = options.guard ?? Guard.standard;
    this.#session =
      options.session === undefined ? undefined : database.withSession?.(options.session);
    if (options.session !== undefined && this.#session === undefined) {
      throw new TypeError("The D1 database does not support sessions.");
    }
  }

  get closed(): boolean {
    return this.#closed;
  }

  execute(stmt: InStatement): Promise<Result<ResultSet>> {
    return this.#guard.settle(async () => {
      const result = await this.#prepare(stmt).run();
      return Results.ok(toResultSet(result));
    });
  }

  batch(stmts: Array<InStatement>): Promise<Result<Array<ResultSet>>> {
    return this.#guard.settle(async () => {
      this.#assertOpen();
      if (stmts.length === 0) return Results.ok([]);
      const database = this.#session ?? this.#database;
      const results = await database.batch(stmts.map((stmt) => this.#prepare(stmt)));
      return Results.ok(results.map(toResultSet));
    });
  }

  executeMultiple(sql: string): Promise<Result<void>> {
    return this.#guard.settle(async () => {
      this.#assertOpen();
      await this.#database.exec(sql);
      return Results.ok(undefined);
    });
  }

  close(): void {
    this.#closed = true;
  }

  #assertOpen(): void {
    if (this.#closed) throw new Error("SQLite client is closed.");
  }

  #prepare(stmt: InStatement): D1PreparedStatementLike {
    this.#assertOpen();
    const database = this.#session ?? this.#database;
    if (typeof stmt === "string") {
      return database.prepare(analyseSql(stmt, { allowPositional: true }).sql);
    }
    if (!stmt || typeof stmt !== "object" || Array.isArray(stmt)) {
      throw new SqlContractError("A SQL statement object or string is required.");
    }
    if (typeof stmt.sql !== "string") {
      throw new SqlContractError("A prepared SQL statement must be a string.");
    }
    if (stmt.args !== undefined && !Array.isArray(stmt.args)) {
      throw new SqlContractError("Prepared SQL arguments must be an array.");
    }

    const statement = database.prepare(analyseSql(stmt.sql, { allowPositional: true }).sql);
    const args = (stmt.args ?? []).map(normaliseArg);
    return args.length === 0 ? statement : statement.bind(...args);
  }
}

function normaliseArg(value: unknown): D1Input {
  assertSqlValue(value, "binding");
  if (value === null || typeof value === "string" || typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) return value;
  throw new SqlContractError("D1 does not support bigint parameters.");
}

function normaliseOutput(value: unknown): Value {
  if (value === null || typeof value === "string" || typeof value === "number") return value;
  if (value instanceof ArrayBuffer) return value.slice(0);
  if (value instanceof Uint8Array) {
    const copy = new Uint8Array(value.byteLength);
    copy.set(value);
    return copy.buffer;
  }
  if (Array.isArray(value)) {
    return Uint8Array.from(value as number[]).buffer;
  }
  throw new SqlContractError("D1 returned an unsupported value.");
}

function toRow(columns: string[], record: Record<string, unknown>): Row {
  const row: Record<string | number, Value> & { length: number } = { length: columns.length };
  for (let index = 0; index < columns.length; index += 1) {
    const name = columns[index]!;
    const value = normaliseOutput(record[name]);
    row[index] = value;
    row[name] = value;
  }
  return row as Row;
}

function toResultSet(result: D1ResultLike): ResultSet {
  const records = (result.results ?? []) as Record<string, unknown>[];
  const columns = records.length > 0 ? Object.keys(records[0]!) : [];
  const rows = records.map((record) => toRow(columns, record));
  const rowsAffected = result.meta.changes ?? 0;
  const lastInsertRowid = result.meta.last_row_id;
  return {
    columns,
    rows,
    rowsAffected,
    lastInsertRowid,
    toJSON: () => ({ columns, rows, rowsAffected, lastInsertRowid }),
  };
}
