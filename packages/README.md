# Kerpa

Kerpa is a local-first, type-safe application framework for SQLite-backed web
apps. A Kerpa app is a browser bundle, a worker that serves it, and a database
behind both. The framework owns the structure — schema, generated CRUD, typed
queries, capabilities, transport, sync, and code generation — and leaves
business policy to the application.

This guide is for developers consuming Kerpa from npm. It describes the
published package names, the project layout, the generation contract, and the
runtime APIs. For the implementation of each package, follow the package
READMEs linked at the end.

> **Status.** The whole-app layer is now generated or configured. From a
> schema and `kerpa.config.ts`, `kerpa generate` produces schema-derived
> validation, tenant scoping, declarative read models, a sync cell, a composed
> Worker entry, CRUD and ops screens, i18n, offline/PWA assets, test
> scaffolds, and deployment recipes. `@kerpa/auth` carries the directory/PIN
> flow. What stays handwritten is the business policy only the application can
> decide — pricing, stock invariants, approvals, custom screens, integrations,
> and deployment topology. See [Current limits](#current-limits) for the exact
> boundary.

## Packages

Kerpa is published under the `@kerpa` scope and is MIT-licensed. The CLI is
`@kerpa/cli` (binary `kerpa`); every library is `@kerpa/<name>`. The monorepo
package names are the published names.

| Package                 | Role                                                                 |
| ----------------------- | -------------------------------------------------------------------- |
| `@kerpa/cli`            | CLI, `defineConfig`, shell/build/dev/db/generate/verify               |
| `@kerpa/backend`        | `Database`, `TableService`, `UseCase`, `CellBase`, planners, results  |
| `@kerpa/schema`         | Canonical schema model, DDL parser, introspection, relation graph     |
| `@kerpa/generate`       | Deterministic emitters for every generated file                       |
| `@kerpa/sql-mapper`     | Typed `.sql` files: parameter and row types from SQLite metadata      |
| `@kerpa/content-mapper` | Build-time `.template.html` parser, types, and Vite plugin           |
| `@kerpa/core`           | `BaseTemplate` → `BaseElement` → … → `BaseApp`, router, events        |
| `@kerpa/store`          | Normalized client cache, optimistic changes, snapshots                |
| `@kerpa/queue`          | Durable mutation queue with idempotency, backoff, offline gating      |
| `@kerpa/session`        | Session lifecycle, persisted sign-in, directory hydration, expiry     |
| `@kerpa/access`         | Action catalog, role grants, approval thresholds, route/view guards   |
| `@kerpa/auth`           | better-auth wrapped as a Cap'n Web RPC adapter                        |
| `@kerpa/rpc`            | Lazy RPC session, envelope decoding, typed calls, reconnect           |
| `@kerpa/client`         | Config discovery, routed sessions, table surface, live updates        |
| `@kerpa/dataset`        | Scoped read model, hydrated once per scope, replaced on demand        |
| `@kerpa/format`         | Currency, number, date and text formatting                            |
| `@kerpa/database`       | SQL-over-HTTP driver re-exports and the `ServiceTarget` seam          |
| `@kerpa/sync`           | Outbox, cursor, ack window, archival, rescue sweep, sync cell         |
| `@kerpa/testing`        | `DomHarness` for element tests and the invariant suite                |
| `@kerpa/desktop`        | Tauri v2 preset, macOS SDK locator, packaging runner                  |
| `@kerpa/typedoc`        | Shared TypeDoc preset used by `kerpa docs`                            |

## Requirements

- Node.js 24 or newer.
- pnpm (Kerpa uses workspace-aware package resolution).
- `workerd` on `PATH` for `kerpa dev` and `kerpa start`.
- Rust and the Tauri v2 prerequisites only for `kerpa desktop`.

The CLI wraps [Vite+](https://vite.plus) (`vp`). Projects do not install
Vitest, Oxlint, Oxfmt, or tsdown directly; use `vp test` in package tests and
the `kerpa` scripts in application `package.json` files.

## Install

A typical app installs the CLI, the server kernel, the browser runtime, and the
build-time mappers:

```bash
# CLI, code generation, and Worker globals
pnpm add -D @kerpa/cli \
  @kerpa/content-mapper \
  @kerpa/schema \
  @kerpa/sql-mapper \
  @cloudflare/workers-types

# server
pnpm add @kerpa/backend \
  @kerpa/database \
  @kerpa/auth \
  @kerpa/sync

# browser
pnpm add @kerpa/core \
  @kerpa/client \
  @kerpa/rpc \
  @kerpa/store \
  @kerpa/queue \
  @kerpa/session \
  @kerpa/access \
  @kerpa/dataset \
  @kerpa/format
```

`pnpm exec kerpa --help` lists every command. Add the common ones to
`package.json`:

```json
{
  "scripts": {
    "dev": "kerpa dev",
    "build": "kerpa build",
    "start": "kerpa start",
    "check": "kerpa check",
    "db:schema": "kerpa db schema",
    "generate": "kerpa generate"
  }
}
```

## Quick start

### 1. Create the project files

```text
my-app/
  kerpa.config.ts
  package.json
  tsconfig.json             # Worker: workerd globals
  tsconfig.app.json         # browser app: DOM globals
  src/
    index.html
    index.ts                 # server entry, created once by `kerpa generate`
    api.ts                   # API facade, created once by `kerpa generate`
    client.ts                # typed client, created once by `kerpa generate`
    normalisers.ts           # normalisers, created once by `kerpa generate`
    app/
      client.ts              # browser entry
      …
    db/
      migrations/0001_init.sql
      schema.json            # written by `kerpa db schema`
      queries/               # optional typed `.sql` files
```

`kerpa create my-app` scaffolds a working todo app — Worker entry, config, a
starter migration, `src/index.html`, a browser entry, and a `ScopedDataset`
store over the generated client — and pins published `@kerpa/*` versions (no
`link:` dependencies). `kerpa generate` then creates the table verticals, the
typed client, and the router it uses. To add Kerpa to an existing project
instead, create the files above yourself and use the dependencies listed under
[Install](#install).

### 2. Write a migration

```sql
-- src/db/migrations/0001_init.sql
CREATE TABLE products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
```

### 3. Configure the project

```ts
// kerpa.config.ts
import { defineConfig } from "@kerpa/cli";

export default defineConfig({
  db: { migrations: "src/db/migrations" },
  schema: {
    json: "src/db/schema.json",
    sql: ["src/db/migrations"],
  },
  generate: {
    // Policy belongs here, not in generated files.
    blockedWrites: {},
  },
  client: {
    entry: "src/app/client.ts",
    html: "src/index.html",
    templatesDir: "src/app/templates",
  },
  server: { entry: "src/index.ts" },
  shell: {
    port: 3000,
    bindings: [
      {
        name: "BACKEND_URL",
        value: "ws://localhost:3000/api",
        exposeToClient: true,
      },
    ],
  },
});
```

Every section is optional. `kerpa build`, `kerpa dev`, and `kerpa start` run
only the steps the project declares or provides on disk.

### 4. Write the canonical schema and generate

```bash
pnpm exec kerpa db schema   # migrations -> src/db/schema.json
pnpm exec kerpa generate    # schema.json -> services, RPCs, API, client
```

`kerpa db schema` writes a deterministic JSON schema. `kerpa generate` writes
the table verticals, the RPC adapters, the API facade, the typed client, and the
schema/planner modules. The first run also creates the project-owned files
(`src/index.ts`, `src/api.ts`, `src/client.ts`, `src/normalisers.ts`).

### 5. Implement the database driver

The generated Worker imports `databaseFor(env)` and expects a
`@kerpa/backend` `Database`. Pick a driver:

```ts
// src/services/database.ts (the generated entry's default import)
import { Database, D1SqlClient } from "@kerpa/backend";

export async function databaseFor(env: Env): Promise<Database> {
  return new Database(new D1SqlClient(env.DB));
}
```

For a local Node process, use the separate SQLite entry point:

```ts
import type { Database } from "@kerpa/backend";
import { openDatabase } from "@kerpa/backend/sqlite";

export async function databaseFor(): Promise<Database> {
  return openDatabase({
    file: ".kerpa/db.sqlite3",
    migrations: ["src/db/migrations"],
  });
}
```

For a database process reached over HTTP (the POS reference shape), use
`createHttpDatabase` from `@kerpa/database`:

```ts
import type { Database } from "@kerpa/backend";
import { createHttpDatabase } from "@kerpa/database";

export async function databaseFor(env: Env): Promise<Database> {
  return createHttpDatabase(env.POS_DB);
}
```

If you keep domain code out of `src/services`, move this file to
`src/domains/transports/database.ts` and update the import in the created-once
`src/index.ts`. The generated entry defaults to `./services/database.ts` so the
first run is self-contained.

### 6. Run

```bash
pnpm exec kerpa dev
# http://localhost:3000
```

`kerpa dev` starts companion services, builds the client and server, writes a
development `workerd.dev.capnp`, serves the worker, and proxies configured
prefixes (including WebSocket upgrades).

## Project layout

```text
kerpa.config.ts
src/
  index.html
  index.ts                    # created once: Worker entry
  api.ts                      # created once: API facade
  client.ts                   # created once: typed client
  normalisers.ts              # created once: normaliser registry
  app/
    client.ts                 # browser entry
    templates/                # *.template.html
    *.element.ts              # one element per file
  db/
    migrations/               # NNNN_description.sql
    queries/                  # *.sql, typed by @kerpa/sql-mapper
    schema.json               # committed canonical schema
    schema.generated.ts       # generated
    relations.generated.ts    # generated
    planner.generated.ts      # generated
  services/                   # generated table verticals + registry.generated.ts
  rpcs/                       # generated transport adapters
  use_cases/
    capabilities/             # created-once capability use cases
    queries/                  # created-once query validators/mappers
    queries.generated.ts      # generated query use cases
  cells/                      # created-once Durable Object scaffolds
  types/                      # generated ambient declarations
workerd.capnp                 # generated by `kerpa shell`
```

### Generated, created once, or yours

| Kind            | Files                                                                                                                                                                | Rule                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **Rewritten**   | `src/db/*.generated.ts`, `src/services/<table>/*.ts`, `src/services/registry.generated.ts`, `src/rpcs/<table>.ts`, `src/rpcs/*.generated.ts`, `src/api.generated.ts`, `src/client.generated.ts`, `src/use_cases/queries.generated.ts` | Never edit. Change the migration or `kerpa.config.ts` and run `kerpa generate`.        |
| **Created once**| `src/index.ts`, `src/api.ts`, `src/client.ts`, `src/normalisers.ts`, `src/use_cases/capabilities/*.ts`, `src/use_cases/queries/<query>.ts`, `src/cells/*.cell.ts`        | The generator writes it only when absent. It is yours after the first run.             |
| **Yours**       | domain policy, capability operations, cells, browser elements/templates, `databaseFor`, migrations, `kerpa.config.ts`                                                | Write freely; keep the import rules below.                                             |

### Import rules

Dependencies point one way:

```text
GeneratedApi -> RPC adapters -> use cases -> database tables
```

- `domains/` may import tables, queries, and backend primitives, but must not
  import generated RPCs or generated use cases.
- Generated files must not import `domains/`. A capability's generated RPC
  adapter imports the created-once use case under `use_cases/capabilities/`,
  and that use case imports the domain operation.
- `src/services/` contains the generated table folders and the registry
  (`registry.generated.ts`, plus the created-once `registry.ts` unless
  `emitRegistryIndex` is `false`). The one exception is the created-once
  `services/database.ts` that the generated Worker imports; move it to
  `src/domains/transports/database.ts` and update `src/index.ts` if you want
  `src/services` to hold generated code only. Put other handwritten code in
  `src/domains/`, `src/use_cases/`, or `src/cells/`.

## The regeneration contract

`kerpa generate` is deterministic: the same schema, config, and query files
produce the same bytes. That is what makes `kerpa generate --check` a reliable
CI gate.

```bash
kerpa generate              # write the whole project
kerpa generate --check      # fail when a generated file is missing or stale
kerpa generate --dry-run    # report changes without writing
kerpa generate --schema src/db/schema.json
```

- A rewritten file is replaced only when its bytes differ.
- A created-once file is skipped when present and reported as `skipped`.
- Every generated file states the schema fingerprint in its header.
- Generated files are already formatted, so `kerpa fmt` cannot make them stale.

Regenerate after a migration, a config change, or a new `.sql` query. Never
hand-edit a rewritten file; the next run will erase it.

## Configuration reference

`kerpa.config.ts` is loaded through Vite, so it can carry functions as well as
data. `defineConfig` is a type helper, not a runtime validator.

| Section    | Purpose                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------- |
| `db`       | Local SQLite file and migration directory. Defaults: `.kerpa/db.sqlite3`, `src/db/migrations`. |
| `schema`   | Canonical schema source: `json`, `sql` files/directories, or a `database` to introspect. |
| `generate` | Everything `@kerpa/generate` accepts: layout, policy, queries, capabilities.   |
| `client`   | Browser entry, HTML shell, templates directory, output directory and filename.            |
| `server`   | Custom Worker entry, output directory and filename.                                       |
| `css`      | Tailwind input and output.                                                                |
| `docs`     | TypeDoc config and output.                                                                |
| `shell`    | Port, health/config paths, security headers, assets, bindings, cells, compatibility date. |
| `desktop`  | Tauri shell configuration.                                                                |
| `dev`      | Companion services, proxy prefixes, watcher toggle.                                       |
| `verify`   | Orphan allowances, `no-innerHTML` allowances, custom invariants.                           |

`generate` is the section most applications edit. It accepts:

| Key                 | Effect                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `layout`            | Move any generated path.                                                                   |
| `include`/`exclude` | Narrow which tables are generated.                                                         |
| `normaliserTags`    | The tags `normalisers.ts` may register. Defaults: `text`, `email`, `sku`, `phone`.         |
| `normaliser`        | `(table, column) => tag \| null`; replaces inference.                                      |
| `defaults`          | `(table, column) => "ulid" \| "now" \| null`; replaces inference.                          |
| `blockedWrites`     | Operations generic CRUD must refuse at runtime. The service still exists; it returns `FORBIDDEN_ERROR`. |
| `types`             | Per-column TypeScript type overrides.                                                      |
| `clientPrefix`      | Dotted prefix for generated client paths.                                                   |
| `queries`           | Typed query descriptors; normally discovered by the CLI.                                   |
| `capabilities`      | Project capabilities to wire as generated use cases and RPC adapters.                      |
| `capabilityRuntime` | The runtime value (`env`, a cell locator) passed to capabilities that ask for it.          |
| `emitRegistryIndex` | Emit the project-owned `registry.ts` re-export. Set `false` to keep `src/services` pure.   |

## Schema and migrations

Migrations are the reviewable source; the migrated database is the accurate
source. The canonical schema is the committed JSON both sides agree on.

```bash
kerpa db migrate            # apply pending migrations to the local SQLite file
kerpa db schema             # write src/db/schema.json from migrations or a database
kerpa db schema --check     # fail when schema.json differs from its source
kerpa db check              # compare committed JSON with migrations/database
kerpa db relations          # print the foreign-key graph
kerpa db verify             # prove every generated file is fresh
```

Migrations live in a flat directory as `NNNN_description.sql`. They are applied
in code-point order, atomically, with immutable SHA-256 checksums. The schema
model preserves declared types, primary keys, nullability, defaults, generated
expressions, `UNIQUE` and foreign-key constraints, explicit indexes, and views.

`schema.json` is not a second source of truth. It is the canonical form used by
the generator, so a parser gap shows up as a `kerpa db check` difference instead
of silently changing generated code.

## Typed SQL queries

Anything generic CRUD cannot express belongs in a `.sql` file:

```sql
-- src/db/queries/revenue.sql
-- @kerpa cardinality=many
SELECT store_id, SUM(total) AS revenue
FROM sales
WHERE store_id = :store_id
GROUP BY store_id;
```

`kerpa generate` discovers the file, infers parameter and row types through
`@kerpa/sql-mapper`, and emits:

- `src/use_cases/queries.generated.ts` — `GeneratedQueries extends UseCase`,
  one method per query.
- `src/rpcs/queries.generated.ts` — `QueriesRpc extends RpcTarget`, exposing
  readable queries. Mutations and `exec` statements stay off the transport.
- `src/use_cases/queries/revenue.ts` — a created-once `Validator` and `Mapper`
  pair. The default input is the SQL parameter type; change it when the UI
  contract differs from the SQL shape.

`GeneratedApi` exposes the adapter as `get queries()`. The generated typed
client does not yet wrap query methods, so call them through the API facade or
`RpcClient.call("queries.revenue", input)`.

Cardinalities: `many` returns `Row[]`, `maybeOne` returns `Row | null`, `one`
requires exactly one row, and `exec` returns the run result. Cardinality is
enforced at runtime.

## Generated backend

### Table verticals

For each included table, `kerpa generate` writes:

```text
src/services/<table>/
  table.ts                  # TableMeta + Row / NewRow / Patch types
  create.service.ts
  read.service.ts
  update.service.ts
  upsert.service.ts
  delete.service.ts
  find-by.service.ts
  query.service.ts
src/rpcs/<table>.ts         # one RpcTarget adapter per table
```

A table with a single-column primary key gets full CRUD. A composite key gets
`query` and `find-by` only. A table without a primary key gets metadata only.

The services are transport-neutral: they hold a `Database`, ask the generated
planner for a plan, execute it, and return a `Result`. They never import
Cap'n Web. The RPC adapter is the only transport-specific file.

`blockedWrites` is enforced by the planner's `WriteGate`: a blocked operation
still exists on the service and RPC surface, but returns a `FORBIDDEN_ERROR`.
Use it for tables whose writes belong to a use case.

### The API facade

`src/api.generated.ts` is rewritten and carries one getter per table, query
capability, and capability. `src/api.ts` is created once and extends it:

```ts
// src/api.ts
import { GeneratedApi } from "./api.generated.ts";

export class Api extends GeneratedApi {
  // Add transports the schema cannot describe: auth(), store(id), service()…
}
```

The generated `src/index.ts` serves the facade over Cap'n Web:

```ts
import { newWorkersRpcResponse } from "capnweb";
import { env } from "cloudflare:workers";

import { Api } from "./api.ts";
import { databaseFor } from "./services/database.ts";

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/api") return new Response("not found", { status: 404 });

    const db = await databaseFor(env);
    try {
      return await newWorkersRpcResponse(request, new Api(db));
    } finally {
      db.close();
    }
  },
} satisfies ExportedHandler<Env>;
```

The entry is created once, so add routes, a sweep handler, or Durable Object
exports without fighting the generator. The generated version only serves
`/api`; a production app usually adds an internal route and cell exports here.
When `capabilityRuntime` is configured, the generated call is
`new Api(db, env as unknown as CapabilityRuntime)`.

### Capabilities

A capability is work one table vertical cannot express: a join, a sequence of
writes, a read model, or a transport to another service. Declare it in
`kerpa.config.ts`:

```ts
const capability = (name: string) => `src/domains/capabilities/${name}.ts`;

export default {
  generate: {
    capabilityRuntime: { module: "src/runtime.ts", name: "CapabilityRuntime" },
    capabilities: [
      {
        name: "SaleCreate",
        getter: "saleCreate",
        module: capability("sale_create"),
        methods: [
          {
            method: "create",
            operation: "createSale",
            args: ["input"],
            runtime: true,
            resultType: {
              module: capability("sale_create"),
              name: "SaleCreateResult",
            },
          },
        ],
      },
    ],
  },
};
```

`kerpa generate` then emits:

- `src/use_cases/capabilities/sale_create.ts` — created once. A
  `SaleCreateUseCase extends UseCase` that holds the database (and runtime) and
  delegates each method to the domain operation through `run()`.
- `src/rpcs/capabilities.generated.ts` — `SaleCreateRpc extends RpcTarget`,
  forwarding to the use case.

The domain operation owns policy, validation, and SQL:

```ts
// src/domains/capabilities/sale_create.ts
import { Results, type Database, type Result } from "@kerpa/backend";
import type { CapabilityRuntime } from "../../runtime.ts";

export interface SaleCreateResult {
  saleId: string;
}

export async function createSale(
  db: Database,
  input: unknown,
  runtime: CapabilityRuntime,
): Promise<Result<SaleCreateResult>> {
  // Validate input, price the sale, write sale + lines + outbox in one batch.
  void runtime; // the cell locator, when this capability needs one
  return Results.ok({ saleId: "sale_…" });
}
```

The generated RPC adapter imports the use case, never `domains/`, so generated
files stay free of application imports. A cell or a test can call the use case
directly because it remains transport-neutral.

### Query use cases

See [Typed SQL queries](#typed-sql-queries). Query policies are created once
per query; the generated use case and RPC adapter are rewritten.

### Cells

`kerpa generate cell <name>` scaffolds a minimal `CellBase` with a `ping()`
method. A cell schedules or transports a use case and contains no SQL. A
Durable Object composes the class and supplies its constructor:

```ts
// src/cells/sync.cell.ts (created once, then yours)
import { CellBase, Results, type Result } from "@kerpa/backend";

export interface SyncCellPing {
  scope: string | null;
}

export class SyncCell extends CellBase<unknown> {
  ping(): Promise<Result<SyncCellPing>> {
    return this.run(async () => Results.ok({ scope: this.scope }));
  }
}
```

Export the class from `src/cells/index.ts` and declare it in `shell.cells` so
`kerpa shell` adds the Durable Object namespace and binding to `workerd.capnp`.
`kerpa verify` checks the barrel export, the namespace, the binding, and the
worker re-export.

The scaffold is intentionally only a ping. A production sync cell (alarm,
retry/backoff, cursor, ack) is still application code; see
[`@kerpa/sync`](./sync/README.md).

## Backend runtime

### Results and problems

Every public service and use case method returns a `Result`, never a rejected
promise. `Guard.standard.settle()` turns an unexpected throw into a failed
result, and `HttpResponses` serialises the same problem document as
`application/problem+json`.

```ts
import { ProblemFactory, Results, type Result } from "@kerpa/backend";

const problems = ProblemFactory.standard;

function validate(input: unknown): Result<string> {
  if (typeof input !== "string") {
    return Results.fail(problems.problem("VALIDATION_ERROR", "Expected a string."));
  }
  return Results.ok(input);
}
```

### Database

`Database` wraps a platform `SqlClient`. A driver implements `execute`,
`batch`, `executeMultiple`, `close`, and `closed`; the kernel supplies `all`,
`get`, `run`, `exec`, and `query` over typed `.sql` modules.

```ts
import { Database } from "@kerpa/backend";

const db = new Database(client);
const rows = await db.all<{ id: string }>('SELECT "id" FROM "products"');
```

Use `db.batch()` when several statements must commit or roll back together.
Typed query modules can be bound without executing them:

```ts
const batch = await db.batch([
  db.bind(createSale, { id, total }),
  db.bind(createOutboxEvent, { id: eventId, payload }),
]);
```

The local SQLite driver runs the whole batch in one transaction. Separate
service calls are not automatically part of a batch.

### Auth

`@kerpa/auth` wraps better-auth as a Kerpa RPC adapter:

```ts
import { createAuth } from "@kerpa/auth";

const { auth, AuthRpc } = createAuth({ secret: env.AUTH_SECRET });
const rpc = new AuthRpc(auth);
```

`AuthRpc extends RpcTarget` and exposes `signUp`, `signIn`, `signInWithPin`,
`signOut`, `session`, `scope`, and `directory`, returning `Result` values. Pass
a better-auth database adapter via `createAuth({ database: d1Adapter(env.DB) })`;
omit it for the in-memory development adapter.

The directory is a `DirectorySource`, not a fixed schema. `MemoryDirectory`
serves tests and development, and `SqlDirectory` maps the application's user,
role, store, and permission tables with configurable names:

```ts
import { createSqlAuth, Pin } from "@kerpa/auth";

const pinHash = await Pin.hash("1234");
const { auth, createRpc } = createSqlAuth(db, {
  auth: { secret: env.AUTH_SECRET },
  directory: {
    tables: { users: "staff", roles: "roles", stores: "stores", permissions: "role_permissions" },
  },
});
const rpc = createRpc({ pin: { minLength: 4, maxLength: 8 } });
```

`signInWithPin({ storeId, pin })` checks active users in that store and mints a
short-lived `pin_…` session; `PinAttempts` locks a key after repeated failures,
and hashes are PBKDF2 (`Pin.hash` / `Pin.verify`). `directory()` never returns a
PIN hash, only `hasPin`. `scope()` resolves a session to the store id a scoped
service should receive. Which principal may perform which mutation is still an
application guard.

### Sync

`@kerpa/sync` owns the domain-neutral outbox protocol:

```ts
import { OutboxAppender, OutboxArchiver, RescueSweep, SyncCell, SyncFeed } from "@kerpa/sync";
```

- `OutboxAppender.toStatement(sql, event)` builds the outbox row to include in
  the same batch as the domain write.
- `SyncFeed(store, peer)` reads a page; `SyncCell` reads, sends, validates the
  acknowledgment, advances the cursor, and schedules the next alarm or
  exponential backoff.
- `OutboxArchiver` copies acknowledged events to an `ArchiveSink` and prunes
  payloads after the retention window.
- `RescueSweep` returns scopes with pending backlog and non-terminal errors so
  the caller can re-arm the corresponding cell.

The host supplies `SyncCellStorage` (Durable Object storage) and
`SyncTransport` (the peer). The cell never throws from `alarm()`. See
[`@kerpa/sync`](./sync/README.md) for the full protocol.

## Browser runtime

### Generated client

`src/client.generated.ts` is rewritten and carries one client class per
queryable table. `src/client.ts` is created once and extends it:

```ts
import { GeneratedClient } from "./client.generated.ts";

export class Client extends GeneratedClient {}
```

Every method calls a dotted path through one invoker:

```ts
import { RpcClient } from "@kerpa/rpc";
import { Client } from "./client.ts";

const client = new Client(new RpcClient({ sessions }));
const page = await client.products.query({ limit: 20 });
const saved = await client.products.create(
  { name: "Tea", price: 120 },
  { signal, idempotencyKey: "create-tea-1" },
);
```

The invoker interface is emitted, not imported, so the client has no runtime
dependency on Cap'n Web or HTTP. `RpcClient` satisfies it structurally. Every
method accepts `signal`, `timeoutMs`, `retry`, and `idempotencyKey` as per-call
options.

`clientPrefix` changes the default path prefix: `"api"` makes a call
`"api.products.create"`. A caller can override it per client with
`new Client(invoker, { prefix: "v2" })`.

### RPC session and router

The generated client calls dotted paths. A Cap'n Web root is an object graph,
so the application maps paths to root calls with `PathRouter`:

```ts
import { newWebSocketRpcSession } from "capnweb";
import {
  ConfigSessionFactory,
  ConfigSource,
  PathRouter,
  RoutedSession,
} from "@kerpa/client";

const routes = new PathRouter<RootApi>()
  .route("products.query", (root, [input]) => root.products().query(input))
  .route("products.create", (root, [input]) => root.products().create(input));

const sessions = new ConfigSessionFactory(
  new ConfigSource(),
  (url) => new RoutedSession(newWebSocketRpcSession<RootApi>(url), routes),
);
```

`kerpa generate router` writes this table from the API surface. The generated
`createPathRouter()` registers every table operation, query method, and
capability method with `PathRouter.routeGenerated`, so a project no longer
hand-maintains one route per dotted path:

```ts
import { createPathRouter } from "./client/router.generated.ts";

const routes = createPathRouter();
```

`RemoteRecords` is the generic table surface for code that dispatches by table
name. It calls `service.call` with `{ table, operation, input }`, so the API
facade must expose a `service(table, operation)` method:

```ts
const tables = new RemoteRecords(rpc);
const rows = await tables.query("products", { limit: 20 });
```

### Elements and templates

`@kerpa/core` supplies the base chain:

```text
BaseTemplate → BaseElement → BaseComponent → BaseSection → BaseLayout → BasePage → BaseApp
```

A `.template.html` file declares one `<template>` whose id matches the file
stem. `@kerpa/content-mapper` turns it into a runtime template plus
`*Data` and `*Refs` interfaces:

```html
<!-- product-card.template.html -->
<template id="product-card">
  <article class="card">
    <h3 data-slot="name"></h3>
    <button data-ref="add" type="button">Add</button>
  </article>
</template>
```

```ts
import { BaseElement, BaseTemplate, BaseUiEvent } from "@kerpa/core";
import template, { type ProductCardData, type ProductCardRefs } from "./product-card.template.html";

export class ProductAdd extends BaseUiEvent<{ name: string }> {
  static readonly eventName = "product:add";
}

export class ProductCardTemplate extends BaseTemplate<ProductCardData> {
  constructor() {
    super(template);
  }
}

export class ProductCard extends BaseElement<ProductCardData, ProductCardRefs> {
  static tag = "product-card";
  static template = new ProductCardTemplate();
  static emits = [ProductAdd] as const;
  static attrs = { name: { type: String, reflect: true } } as const;

  declare name: string;

  onAddClick(): void {
    this.emit(new ProductAdd({ name: this.name ?? "" }));
  }

  update(): void {
    this.patch({ name: this.name ?? "" });
  }
}

BaseElement.define(ProductCard);
```

Register the content mapper in `tsconfig.json` and run TypeScript with
`--runExternalCode`, or run `kerpa types` to write ambient declarations for
editors that do not execute content mappers.

### Store, queue, session, access, dataset

- `@kerpa/store` — normalized entity cache with optimistic changes,
  transactions, dirty tracking, snapshots, and tag invalidation.
- `@kerpa/queue` — serializable mutation queue with idempotency,
  backoff, offline gating, and dead letters.
- `@kerpa/session` — session lifecycle, persisted sign-in, directory
  hydration, expiry.
- `@kerpa/access` — action catalog, role grants, approval
  thresholds, route/view guards.
- `@kerpa/dataset` — scoped read model, hydrated once per scope and
  replaced on demand.

These packages are independent: a small app can use only the client and the
generated client, and add the store/queue/session/access layers when it needs
offline behavior, optimistic UI, or role-based screens.

## Build, run, deploy

### Commands

```bash
kerpa build          # client, HTML, CSS, server worker, docs
kerpa dev            # companions, proxy, watchers, workerd
kerpa start          # serve the built worker
kerpa shell          # shell worker, workerd.capnp, ambient declarations
kerpa types          # template and SQL declarations
kerpa docs           # TypeDoc API pages
```

`kerpa build` writes `build/client.js`, `build/index.html`, `build/server.js`,
`build/tailwind.css`, and `docs/` when the project configures them.
`kerpa shell` writes the static asset worker (`src/server/index.generated.ts`
by default), `workerd.capnp`, and `src/types/shell.d.ts`.

The generated shell serves `/`, `/client.js`, `/tailwind.css`, `/config.json`,
and the configured health path. A custom `server.entry` handles every route the
shell does not claim.

### workerd and the shell

`kerpa shell` generates `workerd.capnp` from `kerpa.config.ts`: modules, socket
port, compatibility date, bindings, Durable Object namespaces, external
services, disk services, outbound networking, and environment secrets. When
`shell` is configured, `kerpa dev` writes a separate `workerd.dev.capnp` with
injected companion URLs; otherwise it uses the existing `workerd.capnp`.

```ts
shell: {
  services: [{ name: "pos-db", address: "127.0.0.1:5174" }],
  disks: [{ name: "archive", writable: true }],
  outbound: { allow: ["public", "private", "local"] },
  durableObjectStorage: "doDisk",
  secrets: ["FLAGSHIP_TOKEN", "SWEEP_TOKEN"],
  bindings: [
    { name: "POS_DB", type: "service", value: "pos-db" },
    { name: "ARCHIVE", type: "service", value: "archive" },
  ],
  cells: [{ className: "SyncCell", uniqueKey: "app:SyncCell" }],
}
```

`type: "secret"` binds an environment variable by name; `type: "service"`
binds another declared service. A hand-written `workerd.capnp` is still
supported by omitting `shell`.

### Local SQLite, D1, and external SQL

| Runtime                     | Driver                                                                 | Notes                                                                 |
| --------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Node/local process          | `openDatabase` from `@kerpa/backend/sqlite`                 | Applies migrations, one transaction per batch.                        |
| Cloudflare Worker + D1      | `D1SqlClient` from `@kerpa/backend`                         | Structural binding types; pass `{ session: "first-primary" }` for sequential consistency. |
| workerd + external DB       | `createHttpDatabase` from `@kerpa/database`                 | One statement, one atomic batch, one multi-statement exec over HTTP.  |

The external SQL wire format is `POST /query`, `POST /batch`, and `POST /exec`.
BLOBs travel as `{ "blob": "<base64>" }`; dates bind as epoch milliseconds;
arrays and objects bind as JSON text. Only positional parameters are supported
on the wire; `bindQuery` resolves named parameters client-side.

### Desktop

```bash
kerpa desktop init
kerpa desktop dev
kerpa desktop build --bundles dmg
```

Configure the Tauri shell under `desktop` in `kerpa.config.ts`. Run the web app
with `kerpa dev` before `kerpa desktop dev`, or supply `serveCommand` when using
`DesktopRunner` programmatically. Set `client.outDir: "dist"` or
`desktop.frontendDist: "../build"` so packaged apps load Kerpa's build output.

## Testing and verification

```bash
kerpa verify        # template graph, no-innerHTML, generated freshness, bindings, cells
kerpa check         # fmt + lint + verify
kerpa fmt
kerpa lint
kerpa typecheck
```

`kerpa verify` runs the built-in invariant suite:

- `TemplateGraphCheck` — template ids, references, orphans, enabled-boolean
  bindings.
- `NoInnerHtmlCheck` — rejects `.innerHTML =` and `.outerHTML =`.
- `FreshnessCheck` — template declarations, generated schema, shell worker, and
  `workerd.capnp`.
- `BindingCheck` — capnp modules/bindings against `kerpa.config.ts` and `Env`.
- `CellExportCheck` — barrel export, namespace, binding, worker re-export.

Projects add their own invariants under `verify.invariants`.

For element tests, `@kerpa/testing` installs `linkedom` globals so
`@kerpa/core` elements can be registered, mounted, flushed, and torn
down without a real browser:

```ts
import { DomHarness } from "@kerpa/testing";

const harness = new DomHarness().install();
const mounted = harness.mount("product-card", { name: "Tea" });
await mounted.flush();
```

Package tests use `vp test`; applications use the `kerpa` scripts.
`kerpa typecheck` checks `tsconfig.json` and, when present,
`tsconfig.app.json`, so the Worker and the browser app are checked with the
globals each one actually has.

## Current limits

`kerpa generate` now produces the whole-app structure, not just the CRUD
shell. From a schema, migrations, `.sql` queries, and `kerpa.config.ts`, it
generates: the table verticals and typed client; schema-derived field rules and
per-table validators; scoped services and a scoped client; server read models
and their browser loaders; the outbox/cursor sync cell and feed; a composed
Worker entry (routes, scheduled handlers, cell exports, a scope resolver, CORS,
graceful close); CRUD and operational screens; the client path router; test
scaffolds; deployment recipes; i18n catalogs; and offline service-worker and
manifest assets.

What still has to be written is the part a schema cannot express:

- **Business policy.** Pricing, discount thresholds, stock invariants,
  approval routing, and reconciliation live in your capability modules and
  policies. The generator wires the transport; you own the rules.
- **Row-level authorization.** Services carry a scope and the Worker resolves
  one per request, and `@kerpa/auth` provides the directory/PIN flow, but
  which principal may mutate which row is an application guard.
- **Custom screens.** Generated screens are a working list/detail/form
  starting point. The product UI — the till, checkout, receipts, reports — is
  handwritten.
- **Integrations and topology.** External services, object-store credentials
  (the archive sink is memory, R2/S3-over-HTTP, or filesystem), and the
  deployment topology are operational decisions.
- **Migration rollback and fixtures.** `db diff`, `db migrate`, `db seed`,
  and `db status` exist; automatic rollback and fixture loading do not.
- **Publishing.** The packages carry publish metadata (`publishConfig`, `dist`
  exports, a `prepare` build) and `kerpa create` pins published `@kerpa/*`
  versions, but nothing is on a registry yet, so the install above describes
  the intended surface.

The detailed assessment, including the Mocho line counts and a prioritized
work list, is in
[`../docs/production-readiness.md`](../docs/production-readiness.md).

## Package reference

| Package                                              | Read this for                                                        |
| ---------------------------------------------------- | -------------------------------------------------------------------- |
| [`@kerpa/cli`](./cli/README.md)                       | Commands, config, shell, build/dev/start, db, verify, desktop.       |
| [`@kerpa/generate`](./generate/README.md)             | Emitters, layout, policy, typed queries, created-once rules.         |
| [`@kerpa/backend`](./backend/README.md)               | Results, database, planners, tables, services, use cases, cells.     |
| [`@kerpa/schema`](./schema/README.md)                 | Canonical model, DDL parsing, introspection, relations, replay.      |
| [`@kerpa/sql-mapper`](./sql-mapper/README.md)         | `.sql` conventions, cardinality, type inference.                     |
| [`@kerpa/content-mapper`](./content-mapper/README.md) | Template directives, generated contracts, Vite plugin, diagnostics.  |
| [`@kerpa/core`](./core/README.md)                     | Base class chain, attributes, events, lifecycle, router.             |
| [`@kerpa/store`](./store/README.md)                   | Entity cache, transactions, optimistic changes, snapshots.           |
| [`@kerpa/queue`](./queue/README.md)                   | Mutation handlers, idempotency, retry, dead letters.                 |
| [`@kerpa/session`](./session/README.md)               | Sign-in, restore, expiry, directory, local adoption.                 |
| [`@kerpa/access`](./access/README.md)                 | Actions, grants, approvals, route/view guards.                       |
| [`@kerpa/auth`](./auth/README.md)                     | better-auth adapter, RPC surface, production adapters.               |
| [`@kerpa/rpc`](./rpc/README.md)                       | Sessions, envelopes, typed calls, cancellation, reconnect.           |
| [`@kerpa/client`](./client/README.md)                 | Config discovery, routed sessions, table surface, live updates.      |
| [`@kerpa/dataset`](./dataset/README.md)               | Scoped read model, hydrate once, apply, events.                      |
| [`@kerpa/format`](./format/README.md)                 | Currency, number, date and text formatting.                          |
| [`@kerpa/database`](./database/README.md)             | HTTP SQL driver, parameter binding, `ServiceTarget`.                 |
| [`@kerpa/sync`](./sync/README.md)                     | Outbox, feed, ack window, archival, rescue, sync cell.               |
| [`@kerpa/testing`](./testing/README.md)               | `DomHarness`, invariants, custom checks.                             |
| [`@kerpa/desktop`](./desktop/README.md)               | Tauri preset, macOS SDK, packaging.                                  |
| [`@kerpa/typedoc`](./typedoc/README.md)               | API documentation preset.                                            |

## Further reading

- [`../README.md`](../README.md) — the framework overview and package map.
- [`../docs/fullstack-todo.md`](../docs/fullstack-todo.md) — an end-to-end Todo
  walkthrough and the remaining extraction work.
- [`../docs/production-readiness.md`](../docs/production-readiness.md) — what
  Mocho still needs beyond the schema, and the prioritized gap list.
- Each package README above — the exact API for that package.
