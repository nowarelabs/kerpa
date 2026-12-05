// A `SqlClient` for a database exposed as a small HTTP service.
//
// Some runtimes cannot host a database in-process. They start a database
// process next to the Worker and reach it through a loopback service binding.
// The wire format assumed here is intentionally tiny: one statement, an atomic
// batch, and a multi-statement exec. A database that serves those three routes
// needs no adapter for Kerpa's generated queries.
//
// Nothing about a transaction is invented: `batch()` is one database
// transaction and aborts the whole batch if any statement fails, which is the
// only atomic primitive this transport offers.

import { Guard } from "./Guard.js";
import { Results } from "./Results.js";
import { SqlDatabase, type ProblemSource } from "./SqlDatabase.js";
import {
  type Client,
  type InArgs,
  type InStatement,
  type ResultSet,
  type Row,
  type RowValue,
  type SqlValue,
} from "./SqlTypes.js";
import { type Result } from "./types.js";

/** The subset of a workerd service binding this driver needs. */
export interface HttpSqlService {
  fetch(input: string | Request, init?: RequestInit): Promise<Response>;
}

/** Backwards-compatible name for the service seam. */
export type DbService = HttpSqlService;

export interface HttpSqlEndpointOptions {
  /** Name used in unreachable errors. Defaults to `sql`. */
  name?: string;
}

interface WireResult {
  columns: string[];
  rows: unknown[][];
  rowsAffected: number;
  lastInsertRowid: number;
}

interface WireError {
  error?: { code?: string; message?: string };
}

type RowObject = Record<string, unknown>;

const POSITIONAL_ONLY =
  "This database transport only supports positional (?) parameters; bind an array of values";

/**
 * BLOBs cross JSON as `{ "blob": base64 }`. A plain base64 string would be
 * indistinguishable from TEXT that happens to look like base64, so the tag is
 * load-bearing in both directions.
 */
type BlobWire = { blob: string };

function isBlob(value: unknown): value is BlobWire {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as BlobWire).blob === "string" &&
    Object.keys(value).length === 1
  );
}

function toWireValue(value: unknown): unknown {
  if (value instanceof Uint8Array) return { blob: base64From(value) };
  if (value instanceof ArrayBuffer) return { blob: base64From(new Uint8Array(value)) };
  return value;
}

function fromWireValue(value: unknown): unknown {
  if (isBlob(value)) return base64ToBuffer(value.blob);
  return value;
}

function base64From(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBuffer(text: string): ArrayBuffer {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** Rows travel positionally with a column list; the driver hands back objects. */
function toObjects(set: WireResult): RowObject[] {
  return set.rows.map((row) => {
    const object: RowObject = {};
    for (let i = 0; i < set.columns.length; i++) {
      object[set.columns[i]!] = fromWireValue(row[i]) ?? null;
    }
    return object;
  });
}

function metaOf(set: WireResult): Record<string, unknown> {
  return { changes: set.rowsAffected, last_row_id: set.lastInsertRowid };
}

async function request(
  service: HttpSqlService,
  name: string,
  path: string,
  body: unknown,
): Promise<unknown> {
  // An external service binding receives every request regardless of the URL's
  // host, so the origin here is a placeholder that keeps the fetch valid.
  const response = await service
    .fetch(`http://${name}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
    .catch((error: unknown) => {
      throw new Error(
        `${name} is unreachable: ${error instanceof Error ? error.message : String(error)}`,
      );
    });

  const text = await response.text();
  let payload: unknown;
  try {
    payload = text === "" ? {} : JSON.parse(text);
  } catch {
    throw new Error(`${name} answered with something that is not JSON: ${text.slice(0, 200)}`);
  }

  if (!response.ok) {
    const failure = payload as WireError;
    // The database's own message text is preserved so a custom `fromError()`
    // can read the constraint out of it, so a duplicate key still maps to a
    // duplicate-field problem.
    throw new Error(failure.error?.message ?? `${name} failed with status ${response.status}`);
  }
  return payload;
}

/** A statement with its bound values; `bind()` returns a new one. */
export class HttpSqlStatement {
  readonly #service: HttpSqlService;
  readonly #name: string;
  readonly #sql: string;
  readonly #values: unknown[];

  constructor(service: HttpSqlService, name: string, sql: string, values: unknown[] = []) {
    this.#service = service;
    this.#name = name;
    this.#sql = sql;
    this.#values = values;
  }

  bind(...values: unknown[]): HttpSqlStatement {
    return new HttpSqlStatement(this.#service, this.#name, this.#sql, values.map(toWireValue));
  }

  async #run(): Promise<WireResult> {
    return (await request(this.#service, this.#name, "/query", {
      sql: this.#sql,
      args: this.#values,
    })) as WireResult;
  }

  async all<T = RowObject>(): Promise<{ results: T[]; meta: Record<string, unknown> }> {
    const set = await this.#run();
    return { results: toObjects(set) as T[], meta: metaOf(set) };
  }

  async run<T = RowObject>(): Promise<{ results: T[]; meta: Record<string, unknown> }> {
    return this.all<T>();
  }

  async first<T = RowObject>(column?: string): Promise<T | null> {
    const { results } = await this.all<RowObject>();
    const row = results[0];
    if (row === undefined) return null;
    if (column === undefined) return row as T;
    return row[column] as T;
  }

  async raw<T = unknown>(options?: { columnNames?: boolean }): Promise<T[]> {
    const set = await this.#run();
    const rows = set.rows.map((row) => row.map(fromWireValue));
    if (options?.columnNames === true) return [set.columns, ...rows] as unknown as T[];
    return rows as unknown as T[];
  }

  /** The statement text and bound values, for `batch()`. */
  toStatement(): { sql: string; args: unknown[] } {
    return { sql: this.#sql, args: this.#values };
  }
}

/** The database object typed queries and the `SqlClient` run against. */
export class HttpSqlEndpoint {
  readonly #service: HttpSqlService;
  readonly #name: string;

  constructor(service: HttpSqlService, options: HttpSqlEndpointOptions = {}) {
    this.#service = service;
    this.#name = options.name ?? "sql";
  }

  prepare(sql: string): HttpSqlStatement {
    return new HttpSqlStatement(this.#service, this.#name, sql);
  }

  async batch(
    statements: HttpSqlStatement[],
  ): Promise<{ results: Record<string, unknown>[]; meta: Record<string, unknown> }[]> {
    const sets = await request(this.#service, this.#name, "/batch", {
      statements: statements.map((statement) => statement.toStatement()),
    });
    return ((sets as { results: WireResult[] }).results ?? []).map((set) => ({
      results: toObjects(set),
      meta: metaOf(set),
    }));
  }

  async exec(sql: string): Promise<{ count: number }> {
    await request(this.#service, this.#name, "/exec", { sql, args: [] });
    return { count: 1 };
  }
}

/** Converts the driver-agnostic input types into values the endpoint can bind. */
function bindValue(value: SqlValue): unknown {
  switch (typeof value) {
    case "string":
    case "number":
      return value;
    case "bigint":
      if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
        throw new Error("A numeric value is outside the range the database can bind.");
      }
      return Number(value);
    case "boolean":
      // SQLite has no boolean type; the schema stores booleans as 0/1.
      return value ? 1 : 0;
    case "object":
      if (value === null) return null;
      // Times are stored as INTEGER milliseconds since the epoch, so a Date must
      // not be turned into an ISO string for a STRICT table.
      if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) throw new Error("A date value is invalid.");
        return value.getTime();
      }
      // ArrayBuffer / Uint8Array pass through as a BLOB.
      return value;
    default:
      throw new Error("A parameter has a type that cannot be bound to SQL.");
  }
}

function bindArgs(args: InArgs | undefined): unknown[] {
  if (args === undefined) return [];
  if (!Array.isArray(args)) throw new Error(POSITIONAL_ONLY);
  return args.map(bindValue);
}

function prepare(db: HttpSqlEndpoint, statement: InStatement): HttpSqlStatement {
  let sql: string;
  let args: InArgs | undefined;
  if (typeof statement === "string") {
    sql = statement;
  } else if (typeof statement === "object" && statement !== null) {
    if (typeof statement.sql !== "string") {
      throw new Error("A statement must contain a SQL string.");
    }
    sql = statement.sql;
    args = statement.args;
  } else {
    throw new Error("A statement must be a SQL string or a { sql, args } object.");
  }

  const values = bindArgs(args);
  const prepared = db.prepare(sql);
  if (values.length === 0) return prepared;
  return prepared.bind(...values);
}

/**
 * The endpoint answers with objects, while `ResultSet` uses array-like rows
 * with named access. Build one row that supports both.
 */
function toRow(columns: string[], object: RowObject): Row {
  const row = Array.from({ length: columns.length }) as unknown as Row;
  for (let i = 0; i < columns.length; i++) {
    const column = columns[i]!;
    const value = (object[column] ?? null) as RowValue;
    row[i] = value;
    row[column] = value;
  }
  return row;
}

/**
 * The endpoint does not return column metadata, so columns are taken from the
 * first row. When a statement returns no rows (plain UPDATE/DELETE, empty
 * result set) the column list is empty; `rowsAffected` still reports the change
 * count.
 */
function toResultSet(result: { results?: RowObject[]; meta?: Record<string, unknown> }): ResultSet {
  const objects = result.results ?? [];
  const columns = objects.length > 0 ? Object.keys(objects[0]!) : [];
  const rows = objects.map((object) => toRow(columns, object));
  const changes = result.meta?.changes;
  const lastRowId = result.meta?.last_row_id;
  const rowsAffected = typeof changes === "number" ? changes : 0;
  const lastInsertRowid = typeof lastRowId === "number" && lastRowId > 0 ? lastRowId : undefined;

  return {
    columns,
    rows,
    rowsAffected,
    lastInsertRowid,
    toJSON() {
      return {
        columns,
        rows: rows.map((row) => columns.map((column) => row[column])),
        rowsAffected,
        lastInsertRowid: lastInsertRowid ?? null,
      };
    },
  };
}

export class HttpSqlClient implements Client {
  readonly #db: HttpSqlEndpoint;
  readonly #guard: Guard;
  #closed = false;

  constructor(db: HttpSqlEndpoint, guard: Guard = Guard.standard) {
    this.#db = db;
    this.#guard = guard;
  }

  get closed(): boolean {
    return this.#closed;
  }

  async execute(statement: InStatement): Promise<Result<ResultSet>> {
    if (this.#closed) throw new Error("The database client is closed.");
    return this.#guard.settle(async () =>
      Results.ok(toResultSet(await prepare(this.#db, statement).all<RowObject>())),
    );
  }

  /**
   * The endpoint runs a batch as a single transaction, in order and
   * non-concurrently. This is the client's atomic primitive.
   */
  async batch(statements: Array<InStatement>): Promise<Result<Array<ResultSet>>> {
    if (this.#closed) throw new Error("The database client is closed.");
    if (!Array.isArray(statements)) throw new Error("batch expects an array of statements.");
    if (statements.length === 0) return Results.ok([]);

    return this.#guard.settle(async () => {
      const prepared = statements.map((statement) => prepare(this.#db, statement));
      return Results.ok((await this.#db.batch(prepared)).map(toResultSet));
    });
  }

  async executeMultiple(sql: string): Promise<Result<void>> {
    if (this.#closed) throw new Error("The database client is closed.");
    if (typeof sql !== "string") throw new Error("exec expects a SQL string.");
    return this.#guard.settle(async () => {
      await this.#db.exec(sql);
      return Results.ok(undefined);
    });
  }

  close(): void {
    this.#closed = true;
  }
}

/**
 * Binds a typed `.sql` query into an `InStatement` and returns a `Database`
 * that maps driver and SQL failures through the supplied guard.
 */
export function createHttpDatabase(
  service: HttpSqlService,
  guard: Guard = Guard.standard,
  options: HttpSqlEndpointOptions & { problems: ProblemSource },
): SqlDatabase {
  return new SqlDatabase(
    new HttpSqlClient(new HttpSqlEndpoint(service, options), guard),
    options.problems,
    guard,
  );
}
