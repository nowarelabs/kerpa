// A loopback HTTP server that exposes a local SQLite database to a Worker.
//
// workerd cannot open a database file directly, so a desktop app starts this
// process beside the Worker and points a `NOTEMAN_DB_URL`-style binding at it.
// The wire format is the one `HttpSqlClient` speaks: GET /ping plus POST
// /query, /batch and /exec. The server is a thin adapter over `openDatabase`;
// migrations run before it starts listening.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import type { InStatement, InValue, ResultSet } from "./SqlTypes.js";
import { openDatabase, type OpenDatabaseOptions } from "./LocalDatabase.js";
import type { Database } from "./Database.js";

export interface LocalSqliteServerOptions extends OpenDatabaseOptions {
  /** Service name answered by GET /ping. Defaults to `kerpa-db`. */
  service?: string;
  /** Bind host. Defaults to `127.0.0.1`. */
  host?: string;
  /** Bind port. Defaults to 0, which lets the OS choose a free port. */
  port?: number;
}

export interface LocalSqliteServer {
  readonly service: string;
  readonly url: string;
  readonly database: Database;
  readonly server: Server;
  close(): Promise<void>;
}

function wire(set: ResultSet) {
  return {
    columns: set.columns,
    rows: set.rows.map((row) => Array.from(row)),
    rowsAffected: set.rowsAffected,
    lastInsertRowid: set.lastInsertRowid ?? 0,
  };
}

function fail(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify({ error: { code: "SQL_ERROR", message } }));
}

function read(request: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      try {
        resolve(text === "" ? {} : (JSON.parse(text) as Record<string, unknown>));
      } catch (error) {
        reject(error);
      }
    });
    request.on("error", reject);
  });
}

/** Decodes the `{ blob: base64 }` tag `HttpSqlClient` uses for BLOBs. */
function decodeArg(value: unknown): InValue {
  if (value === null || typeof value === "string" || typeof value === "number") return value;
  if (typeof value === "boolean") return value;
  if (typeof value === "object" && value !== null) {
    const blob = (value as { blob?: unknown }).blob;
    if (typeof blob === "string") {
      const bytes = Buffer.from(blob, "base64");
      return new Uint8Array(bytes);
    }
  }
  throw new TypeError("Unsupported SQL argument in HTTP request.");
}

function decodeStatement(statement: unknown): InStatement {
  if (typeof statement === "string") return statement;
  if (typeof statement === "object" && statement !== null) {
    const record = statement as { sql?: unknown; args?: unknown };
    if (typeof record.sql !== "string") throw new TypeError("A statement needs a SQL string.");
    const args = Array.isArray(record.args) ? record.args.map(decodeArg) : [];
    return { sql: record.sql, args };
  }
  throw new TypeError("A statement must be a SQL string or an object.");
}

/**
 * Starts the HTTP SQL service on a local database. The returned `url` is the
 * loopback origin the Worker binding should target.
 */
export async function startLocalSqliteServer(
  options: LocalSqliteServerOptions = {},
): Promise<LocalSqliteServer> {
  const service = options.service ?? "kerpa-db";
  const host = options.host ?? "127.0.0.1";
  const database = await openDatabase(options);

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const url = new URL(request.url ?? "/", `http://${host}`);

    if (request.method === "GET" && url.pathname === "/ping") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true, service }));
      return;
    }

    if (request.method !== "POST") {
      fail(response, 405, "Only GET /ping and POST statements are supported.");
      return;
    }

    let body: Record<string, unknown>;
    try {
      body = await read(request);
    } catch (error) {
      fail(response, 400, error instanceof Error ? error.message : String(error));
      return;
    }

    try {
      if (url.pathname === "/query") {
        const statement = decodeStatement({ sql: body.sql, args: body.args });
        const result = await database.client.execute(statement);
        if (!result.ok) {
          fail(response, 400, result.problem.detail);
          return;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(wire(result.value)));
        return;
      }

      if (url.pathname === "/batch") {
        const raw = Array.isArray(body.statements) ? body.statements : [];
        const statements = raw.map(decodeStatement);
        const result = await database.client.batch(statements);
        if (!result.ok) {
          fail(response, 400, result.problem.detail);
          return;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ results: result.value.map(wire) }));
        return;
      }

      if (url.pathname === "/exec") {
        const sql = typeof body.sql === "string" ? body.sql : "";
        const result = await database.client.executeMultiple(sql);
        if (!result.ok) {
          fail(response, 400, result.problem.detail);
          return;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ applied: true }));
        return;
      }

      fail(response, 404, `Unknown route ${url.pathname}.`);
    } catch (error) {
      fail(response, 400, error instanceof Error ? error.message : String(error));
    }
  };

  const server = createServer((request, response) => {
    void handle(request, response);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : (options.port ?? 0);
  const url = `http://${host}:${port}`;

  return {
    service,
    url,
    database,
    server,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          database.close();
          resolve();
        });
      }),
  };
}

/** True when a compatible service already answers at `url`. */
export async function isLocalSqliteServerRunning(
  url: string,
  service = "kerpa-db",
): Promise<boolean> {
  try {
    const response = await fetch(new URL("/ping", url), { cache: "no-store" });
    if (!response.ok) return false;
    const body = (await response.json()) as { ok?: boolean; service?: string };
    return body.ok === true && body.service === service;
  } catch {
    return false;
  }
}
