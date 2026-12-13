# Building a full-stack Todo app with Kerpa

This walkthrough creates a minimal Todo application end to end: a SQLite-backed
worker that serves a Cap'n Web RPC API, and a browser app that reads and writes
todos through `@kerpa/client`. It mirrors the conventions used by the
`pos-backend` / `pos-app` reference, but stripped to one table.

## 0. Prerequisites

- Node 22+, `pnpm` (or a kerpa workspace checkout).
- The Kerpa CLI on `PATH`: `kerpa --version`.

## 1. Scaffold

```bash
kerpa create todo-app
cd todo-app
pnpm install   # or: symlink node_modules/@kerpa like the reference apps
```

`kerpa create` writes a working skeleton: `kerpa.config.ts`, a `todos`
migration, `src/services/database.ts` (a stub you implement), `src/env.d.ts`,
the Worker's tsconfig, the browser app's `tsconfig.app.json`, and a todo UI
(`src/index.html`, `src/app/client.ts`, `src/app/store.ts`, `src/app/rpc.ts`).
It then prints the next steps.

## 2. Define the schema

Edit `src/db/migrations/0001_todos.sql`:

```sql
CREATE TABLE todos (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
```

Then generate the canonical schema and the table vertical:

```bash
kerpa db schema          # writes src/db/schema.json
kerpa generate            # services/todos/*, rpcs/todos.ts, api.generated.ts, client.generated.ts, src/index.ts
```

`kerpa generate` never overwrites `src/api.ts`, `src/client.ts` or `src/index.ts`,
so your edits there survive regeneration.

## 3. Implement the database driver

Replace the stub in `src/services/database.ts` with a real driver. The simplest
beta option is a service binding to a local SQLite process (see
`services/atlas/scripts/serve-db.ts` for the wire format and
`services/atlas/kerpa.config.ts` for the `shell.services` + `bindings` pair);
on Cloudflare, use `D1SqlClient` from `@kerpa/backend` against a D1 binding. The
contract is one function:

```ts
export async function databaseFor(env: Env): Promise<Database> { … }
```

## 4. The backend is done

`src/api.ts` (generated index) already extends `GeneratedApi`, which exposes one
getter per table:

```ts
import { GeneratedApi } from "./api.generated.ts";
export class Api extends GeneratedApi {}
```

`src/index.ts` (generated) serves it over Cap'n Web and passes the resolved
scope through the facade:

```ts
const db = await databaseFor(env);
return await newWorkersRpcResponse(request, new Api(db, scope));
```

Run it:

```bash
kerpa shell   # writes workerd.capnp from kerpa.config.ts
kerpa start   # serves the worker on the configured port
```

## 5. Frontend

The browser app lives in `src/app`. `kerpa generate` writes the router, so the
RPC wiring is one import:

```ts
// src/app/rpc.ts
const routes = createPathRouter(); // src/client/router.generated.ts
const sessions = new ConfigSessionFactory(new ConfigSource(), (url) =>
  new RoutedSession(newWebSocketRpcSession<GeneratedApi>(url) as Root, routes),
);
export const rpc = new RpcClient({ sessions });
export const client = new Client(rpc); // src/client.ts
```

A `ScopedDataset<TodoDocument>` holds the read model and calls
`client.todos.*`; mutations update the document and then `emit()`. Templates
are `.template.html` files patched in place by `@kerpa/content-mapper`, or the
generated screens under `src/screens`.

```bash
kerpa types      # ambient declarations for templates and SQL
kerpa dev        # frontend + backend + workerd together
```

## 6. Verify

```bash
kerpa check                # format, lint, invariants
kerpa typecheck            # tsc for the Worker and the browser app
kerpa generate --check     # fail when a generated file is missing or stale
kerpa verify               # template graph, no-innerHTML, binding checks
```

## Security (baked in)

Kerpa defaults to a secure posture even for local-first apps:

- **Auth cookies**: `@kerpa/auth` configures better-auth with `httpOnly`,
  `SameSite=Lax` and `Secure` (in production / over HTTPS) cookies, plus
  `trustedOrigins` CSRF origin checks. Tokens never reach JavaScript.
- **No localStorage tokens**: use `CookieVault` from `@kerpa/session`; `read()`
  returns `null` and the cookie is set/cleared by the server. Restore the
  session via `auth.session()` and adopt it with `sessions.use()`.
- **Shell headers**: the generated asset worker sends `x-content-type-options`,
  `x-frame-options`, `referrer-policy`, `cross-origin-opener-policy`,
  `strict-transport-security` and a restrictive `permissions-policy`.
- **Same-origin by default**: the dev proxy forwards `/api` to the backend, so
  cookies flow on the same origin with no CORS.

## What Kerpa gives you vs. what you write

| Provided by Kerpa | You write |
|---|---|
| `@kerpa/backend` (Database, TableService, Result, ProblemFactory) | `databaseFor()` for your runtime |
| `kerpa generate table` (services, RPC adapter, registry) | Domain use cases and cells |
| `kerpa generate` (Worker entry) | `src/api.ts` extensions (use cases, auth) |
| `@kerpa/client` (config, routed sessions, table surface, live updates) | screens and elements |
| `@kerpa/generate` (router, generated client) | `src/app/rpc.ts` session wiring |
| `@kerpa/auth` (better-auth RPC adapter, directory, PIN sessions) | `src/api.ts` `auth()` getter + frontend session |
| `@kerpa/core` / content-mapper (templates, elements, pages) | `.template.html` + element classes |
| `kerpa shell` (workerd.capnp, asset worker) | `kerpa.config.ts` |

## From the todo app to Mocho

`kerpa create` already writes the todo app, including the frontend. From there:

- **`kerpa generate`** adds validation, scoping, datasets, sync, screens,
  i18n, PWA assets, tests, and deployment recipes from `kerpa.config.ts`.
- **`@kerpa/auth`** carries the directory and PIN flow; extend `src/api.ts`
  with `createSqlAuth` when the app has users, roles, and stores.
- **`@kerpa/generate`** keeps the router and typed client in step with the
  schema; the only handwritten transport file is `src/app/rpc.ts`.

The supported workflow is the one this document follows: scaffold with
`kerpa create`, implement `databaseFor`, then `kerpa db schema`,
`kerpa generate`, and `kerpa dev`.
