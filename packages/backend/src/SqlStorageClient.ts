// A `SqlClient` for a Durable Object's SQLite storage.
//
// The kernel speaks one narrow SQL surface: positional `?` parameters,
// statement execution and an atomic `batch()`. A Durable Object exposes its
// embedded SQLite through `ctx.storage.sql` and atomicity through
// `storage.transactionSync()`. This adapter maps the two without importing a
// platform module, so generated and handwritten Durable Objects share one
// implementation.

import { Database } from "./Database.js";
import { Guard } from "./Guard.js";
import { Results } from "./Results.js";
import type {
  InStatement,
  InValue,
  ResultSet,
  Row,
  SqlClient,
  Value,
} from "./SqlTypes.js";
import type { Result } from "./types.js";

/** Structural subset of a Durable Object SQLite cursor. */
export interface SqlStorageCursorLike {
  readonly columnNames: Iterable<string>;
  toArray(): Record<string, unknown>[];
  readonly rowsWritten?: number;
}

/** Structural subset of a Durable Object SQLite handle. */
export interface SqlStorageLike {
  exec(sql: string, ...bindings: unknown[]): SqlStorageCursorLike;
}

/** Structural subset of a Durable Object storage handle. */
export interface DurableObjectStorageLike {
  readonly sql: SqlStorageLike;
  transactionSync<T>(operation: () => T): T;
}

/** Structural subset of the state a Durable Object constructor receives. */
export interface DurableObjectStateLike {
  readonly id?: { readonly name?: string | null };
  readonly storage: DurableObjectStorageLike;
}

type SqlStorageValue = null | number | string | ArrayBuffer;

function toBinding(value: InValue): unknown {
  if (value === null || typeof value === "string" || typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "bigint") {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw new TypeError("Durable Object SQLite does not support out-of-range bigint parameters.");
    }
    return Number(value);
  }
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) {
    const copy = new Uint8Array(value.byteLength);
    copy.set(value);
    return copy.buffer;
  }
  if (value instanceof ArrayBuffer) return value.slice(0);
  throw new TypeError("Durable Object SQLite does not support this parameter type.");
}

function toValue(value: SqlStorageValue): Value {
  if (value instanceof ArrayBuffer) return value.slice(0);
  return value;
}

function statementOf(statement: InStatement): { sql: string; args: InValue[] } {
  if (typeof statement === "string") return { sql: statement, args: [] };
  if (!statement || typeof statement.sql !== "string") {
    throw new TypeError("A SQL statement object or string is required.");
  }
  if (statement.args !== undefined && !Array.isArray(statement.args)) {
    throw new TypeError("Prepared SQL arguments must be an array.");
  }
  return { sql: statement.sql, args: statement.args ?? [] };
}

function run(sql: SqlStorageLike, statement: InStatement): ResultSet {
  const { sql: text, args } = statementOf(statement);
  const cursor = sql.exec(text, ...args.map(toBinding));
  const columns = [...cursor.columnNames];
  const records = cursor.toArray() as Record<string, SqlStorageValue>[];
  const rows: Row[] = records.map((record) => {
    const row: Row = { length: columns.length };
    columns.forEach((column, index) => {
      const value = toValue(record[column] ?? null);
      row[index] = value;
      row[column] = value;
    });
    return row;
  });
  const rowsAffected = cursor.rowsWritten ?? 0;

  return {
    columns,
    rows,
    rowsAffected,
    lastInsertRowid: undefined,
    toJSON() {
      return {
        columns,
        rows: rows.map((row) => columns.map((column) => row[column] ?? null)),
        rowsAffected,
        lastInsertRowid: null,
      };
    },
  };
}

/** Splits a migration script into statements while respecting quoted strings. */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let quote: "'" | '"' | "`" | "]" | null = null;
  let comment: "--" | "/*" | null = null;

  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index] ?? "";
    const next = sql[index + 1] ?? "";

    if (comment === "/*") {
      if (character === "*" && next === "/") {
        comment = null;
        index += 1;
      }
      continue;
    }
    if (comment === "--") {
      if (character === "\n") {
        comment = null;
        current += character;
      }
      continue;
    }

    if (quote !== null) {
      current += character;
      if (quote === "]") {
        if (character === "]") quote = null;
      } else if (character === quote) {
        if (next === quote) {
          current += next;
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }

    if (character === "-" && next === "-") {
      comment = "--";
      index += 1;
      continue;
    }
    if (character === "/" && next === "*") {
      comment = "/*";
      index += 1;
      continue;
    }
    if (character === "'" || character === '"' || character === "`") {
      quote = character;
      current += character;
      continue;
    }
    if (character === "[") {
      quote = "]";
      current += character;
      continue;
    }

    if (character === ";") {
      if (current.trim() !== "") statements.push(current.trim());
      current = "";
      continue;
    }

    current += character;
  }

  if (current.trim() !== "") statements.push(current.trim());
  return statements;
}

export class SqlStorageClient implements SqlClient {
  readonly #sql: SqlStorageLike;
  readonly #storage: DurableObjectStorageLike;
  readonly #guard: Guard;
  #closed = false;

  constructor(storage: DurableObjectStorageLike, guard: Guard = Guard.standard) {
    this.#storage = storage;
    this.#sql = storage.sql;
    this.#guard = guard;
  }

  get closed(): boolean {
    return this.#closed;
  }

  execute(statement: InStatement): Promise<Result<ResultSet>> {
    return this.#guard.settle(async () => {
      this.#assertOpen();
      return Results.ok(run(this.#sql, statement));
    });
  }

  batch(statements: InStatement[]): Promise<Result<ResultSet[]>> {
    return this.#guard.settle(async () => {
      this.#assertOpen();
      if (statements.length === 0) return Results.ok([]);
      const results = this.#storage.transactionSync(() =>
        statements.map((statement) => run(this.#sql, statement)),
      );
      return Results.ok(results);
    });
  }

  executeMultiple(sql: string): Promise<Result<void>> {
    return this.#guard.settle(async () => {
      this.#assertOpen();
      const statements = splitSqlStatements(sql);
      if (statements.length > 0) {
        this.#storage.transactionSync(() => {
          for (const statement of statements) this.#sql.exec(statement);
        });
      }
      return Results.ok(undefined);
    });
  }

  close(): void {
    this.#closed = true;
  }

  #assertOpen(): void {
    if (this.#closed) throw new Error("The database client is closed.");
  }
}

/** A Kerpa database bound to one Durable Object's SQLite storage. */
export function databaseFor(ctx: DurableObjectStateLike, guard: Guard = Guard.standard): Database {
  return new Database(new SqlStorageClient(ctx.storage, guard), guard);
}

/**
 * Runs an idempotent schema for a Durable Object. Generated migrations use
 * `CREATE TABLE IF NOT EXISTS`, so this is safe to call on every wake-up.
 */
export async function migrate(db: Database, schema: string): Promise<void> {
  const result = await db.exec(schema);
  if (!result.ok) throw new Error(result.problem.detail);
}

/** Runs several migration scripts in order. */
export async function migrateAll(db: Database, schemas: readonly string[]): Promise<void> {
  for (const schema of schemas) await migrate(db, schema);
}
