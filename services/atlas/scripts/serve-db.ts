// The local SQLite process Atlas runs beside the Worker.
//
// workerd cannot open a database file, so the backend reaches this process over
// loopback through the ATLAS_DB service binding. The wire format is the small
// one `@kerpa/backend`'s `HttpSqlClient` already speaks: one statement, one
// atomic batch, one multi-statement exec.
//
// Everything below the transport is Kerpa: `openDatabase` applies the committed
// migrations, owns the connection and returns the same `Database` the rest of
// the project uses.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import { openDatabase } from "@kerpa/backend/sqlite";
import type { InStatement, ResultSet } from "@kerpa/backend";

const HOST = "127.0.0.1";
const PORT = Number(process.env.ATLAS_DB_PORT ?? "3021");
const FILE = process.env.ATLAS_DB_PATH ?? ".atlas/db.sqlite3";
const MIGRATIONS = process.env.ATLAS_DB_MIGRATIONS ?? "src/db/migrations";

const database = await openDatabase({ file: FILE, migrations: MIGRATIONS });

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

async function read(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${HOST}:${PORT}`);

  if (request.method === "GET" && url.pathname === "/ping") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: true }));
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

  const sql = typeof body.sql === "string" ? body.sql : "";
  const args = Array.isArray(body.args) ? body.args : [];

  try {
    if (url.pathname === "/query") {
      const result = await database.client.execute({ sql, args });
      if (!result.ok) {
        fail(response, 400, result.problem.detail);
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(wire(result.value)));
      return;
    }

    if (url.pathname === "/batch") {
      const statements = Array.isArray(body.statements) ? (body.statements as InStatement[]) : [];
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
}

const server = createServer((request, response) => {
  void handle(request, response);
});

server.listen(PORT, HOST, () => {
  console.log(`atlas-db listening on http://${HOST}:${PORT}`);
  console.log(`atlas-db database  ${FILE}`);
});

function stop(): void {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);
