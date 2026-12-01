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

`kerpa create` writes a backend skeleton: `kerpa.config.ts`, a `todos`
migration, `src/services/database.ts` (a stub you implement), `src/env.d.ts`,
and the frontend shell. It then prints the next steps.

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
kerpa generate            # services/todos/*, rpcs/todos.ts, api.generated.ts, client.generated.ts
kerpa generate server     # src/index.ts (Worker entry; created once)
```

`kerpa generate` never overwrites `src/api.ts`, `src/client.ts` or `src/index.ts`,
so your edits there survive regeneration.

## 3. Implement the database driver

Replace the stub in `src/services/database.ts` with a real driver. The simplest
beta option is a service binding to a local SQLite process (see
`pos-backend/src/services/pos-db.ts`); on Cloudflare, use `D1SqlClient` from
`@kerpa/backend` against a D1 binding. The contract is one function:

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

`src/index.ts` (generated) serves it over Cap'n Web:

```ts
const db = await databaseFor(env);
return await newWorkersRpcResponse(request, new Api(db));
```

Run it:

```bash
kerpa shell   # writes workerd.capnp from kerpa.config.ts
kerpa start   # serves the worker on the configured port
```

## 5. Frontend

The frontend lives in its own package (see `pos-app`). The RPC wiring is the
same shape as the reference:

```ts
// src/app/rpc.ts
const routes = new PathRouter<RootApi>()
  .route("todos.query", (root, [i]) => root.todos().query(i))
  .route("todos.create", (root, [i]) => root.todos().create(i))
  .route("todos.update", (root, [i]) => root.todos().update(i as { id: string; patch: unknown }))
  .route("todos.delete", (root, [i]) => root.todos().delete(i as { id: string }));
```

A `ScopedDataset<TodoDocument>` holds the read model; mutations call `tables.*`
and then `emit()`. Templates are `.template.html` files patched in place by
`@kerpa/content-mapper`.

```bash
kerpa types      # ambient declarations for templates and SQL
kerpa dev        # frontend + backend + workerd together
```

## 6. Verify

```bash
kerpa check      # format, lint, invariants, freshness
kerpa verify     # template graph, no-innerHTML, binding checks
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
| `kerpa generate server` (Worker entry) | `src/api.ts` extensions (use cases, auth) |
| `@kerpa/client` (config, routed sessions, table calls, live updates) | `src/app/rpc.ts` routes + `api` object |
| `@kerpa/auth` (better-auth RPC adapter) | `src/api.ts` `auth()` getter + frontend session |
| `@kerpa/core` / content-mapper (templates, elements, pages) | `.template.html` + element classes |
| `kerpa shell` (workerd.capnp, asset worker) | `kerpa.config.ts` |

## Extracting more from pos-backend

The remaining work to make Kerpa fully self-contained for full-stack apps:

- **`kerpa generate rpc <table>`** — the RPC adapter is already emitted by
  `kerpa generate table`; a dedicated command would just re-run that slice.
- **`@kerpa/auth-backend`** — the directory + PIN sign-in use case from
  `pos-backend` (`AuthenticationRpc` / `AuthenticationUseCase`) is still
  copy-pasted per app. Extracting it into a package removes the last piece of
  hand-written backend boilerplate.
- **`kerpa create`** (shipped) scaffolds the skeleton above; a future
  `--template todo` would also drop in the frontend package.

Until those land, the supported workflow is the one this document follows:
scaffold with `kerpa create`, implement `databaseFor`, then `kerpa db schema`,
`kerpa generate`, `kerpa generate server`, and `kerpa dev`.
