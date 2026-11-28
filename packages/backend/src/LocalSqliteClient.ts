// Local SQLite `SqlClient` backed by Node's built-in `node:sqlite`.
//
// This module is reachable only through the local SQLite entry point, so
// Worker-safe root imports never pull in `node:sqlite`.

import { DatabaseSync } from "node:sqlite";

import { Guard } from "./Guard.js";
import { Results } from "./Results.js";
import { analyseSql, assertSqlValue, SqlContractError } from "./SqlQuery.js";
import type { InStatement, ResultSet, Row, SqlClient, SqlValue, Value } from "./SqlTypes.js";
import type { Result } from "./types.js";

export interface LocalSqliteOptions {
  readOnly?: boolean;
  guard?: Guard;
}

type SqliteInput = null | number | bigint | string | Uint8Array;

export class LocalSqliteClient implements SqlClient {
  readonly #db: DatabaseSync;
  readonly #guard: Guard;
  #closed = false;

  constructor(path: string, options: LocalSqliteOptions = {}) {
    this.#db = new DatabaseSync(path, options.readOnly ? { readOnly: true } : {});
    this.#guard = options.guard ?? Guard.standard;

    try {
      this.#db.exec("PRAGMA foreign_keys = ON;");
      this.#db.exec("PRAGMA busy_timeout = 5000;");
      if (!options.readOnly) this.#db.exec("PRAGMA journal_mode = WAL;");
    } catch (error) {
      try {
        this.#db.close();
      } catch {
        // Preserve the startup failure.
      }
      throw error;
    }
  }

  get closed(): boolean {
    return this.#closed;
  }

  execute(stmt: InStatement): Promise<Result<ResultSet>> {
    return this.#guard.settle(async () => Results.ok(this.#runOne(stmt)));
  }

  batch(stmts: Array<InStatement>): Promise<Result<Array<ResultSet>>> {
    return this.#guard.settle(async () => {
      const results = this.transaction((sqlite) =>
        stmts.map((stmt) => {
          if (typeof stmt === "string") {
            sqlite.exec(stmt);
            return emptyResultSet();
          }
          return this.#runPrepared(stmt);
        }),
      );
      return Results.ok(results);
    });
  }

  executeMultiple(sql: string): Promise<Result<void>> {
    return this.#guard.settle(async () => {
      this.#assertOpen();
      this.#db.exec(sql);
      return Results.ok(undefined);
    });
  }

  /**
   * Package-internal synchronous transaction primitive. The raw connection is
   * supplied so the migrator can re-read state after `BEGIN IMMEDIATE`.
   */
  transaction<T>(operation: (sqlite: DatabaseSync) => T): T {
    this.#assertOpen();
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const value = operation(this.#db);
      this.#db.exec("COMMIT");
      return value;
    } catch (error) {
      try {
        this.#db.exec("ROLLBACK");
      } catch {
        // Rollback must never hide the operation or commit failure.
      }
      throw error;
    }
  }

  close(): void {
    if (this.#closed) return;
    this.#db.close();
    this.#closed = true;
  }

  #assertOpen(): void {
    if (this.#closed) throw new Error("SQLite client is closed.");
  }

  #runOne(stmt: InStatement): ResultSet {
    this.#assertOpen();
    if (typeof stmt === "string") return this.#runPrepared(stmt);
    if (!stmt || typeof stmt !== "object" || Array.isArray(stmt)) {
      throw new SqlContractError("A SQL statement object or string is required.");
    }
    return this.#runPrepared(stmt);
  }

  #runPrepared(stmt: InStatement): ResultSet {
    this.#assertOpen();
    const sql = typeof stmt === "string" ? stmt : stmt.sql;
    const suppliedArgs = typeof stmt === "string" ? undefined : stmt.args;
    if (typeof sql !== "string") {
      throw new SqlContractError("A prepared SQL statement must be a string.");
    }
    if (suppliedArgs !== undefined && !Array.isArray(suppliedArgs)) {
      throw new SqlContractError("Prepared SQL arguments must be an array.");
    }

    const analysis = analyseSql(sql, { allowPositional: true });
    const args = (suppliedArgs ?? []).map((value) => normaliseArg(value));
    const prepared = this.#db.prepare(analysis.sql);
    const columns = (
      prepared as unknown as { columns(): Array<{ name: string }> }
    )
      .columns()
      .map((column) => column.name);

    if (columns.length > 0) {
      const records = prepared.all(...args) as Array<Record<string, unknown>>;
      const rows = records.map((record) => toRow(columns, record));
      return {
        columns,
        rows,
        rowsAffected: 0,
        lastInsertRowid: undefined,
        toJSON: () => ({ columns, rows, rowsAffected: 0, lastInsertRowid: undefined }),
      };
    }

    const info = prepared.run(...args);
    const rowsAffected = safeMetadataNumber(info.changes);
    const lastInsertRowid = safeMetadataNumber(info.lastInsertRowid);
    return {
      columns: [],
      rows: [],
      rowsAffected,
      lastInsertRowid,
      toJSON: () => ({ columns: [], rows: [], rowsAffected, lastInsertRowid }),
    };
  }
}

function normaliseArg(value: unknown): SqliteInput {
  assertSqlValue(value, "binding");
  if (value === null || typeof value === "string" || typeof value === "number") return value;
  if (typeof value === "bigint") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof ArrayBuffer) {
    try {
      return new Uint8Array(value);
    } catch {
      throw new SqlContractError("Unsupported SQL value for parameter \"binding\".");
    }
  }
  return value;
}

function normaliseOutput(value: unknown): Value {
  if (value === null || typeof value === "string" || typeof value === "number") return value;
  if (value instanceof Uint8Array) {
    const copy = new Uint8Array(value.byteLength);
    copy.set(value);
    return copy.buffer;
  }
  throw new SqlContractError("SQLite returned an unsupported value.");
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

function safeMetadataNumber(value: number | bigint): number {
  if (typeof value === "number") return value;
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new SqlContractError("bigint outside the safe integer range");
  }
  return Number(value);
}

function emptyResultSet(): ResultSet {
  return {
    columns: [],
    rows: [],
    rowsAffected: 0,
    lastInsertRowid: undefined,
    toJSON: () => ({ columns: [], rows: [], rowsAffected: 0, lastInsertRowid: undefined }),
  };
}
