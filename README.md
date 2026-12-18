# Kerpa

Kerpa is a local-first, type-safe web application framework. A Kerpa app is a
set of custom elements in the browser, a worker that serves them, and a SQLite
database behind both. The framework owns the structure — templates, elements,
state, transport, sync and code generation — and leaves business policy to the
application.

Everything runs on the same runtime that deploys to Cloudflare Workers: the
browser packages are DOM-only, the server packages are workerd-only, and Node.js
appears only in the tooling (schema, generate, CLI, desktop).

## Quick start

```bash
nix develop        # Node, pnpm, vp, workerd
pnpm install
cd services/app
pnpm dev           # http://localhost:3000
```

`services/app` is a complete example. `services/atlas` is the full-stack
reference: a local-first C4 blueprint studio with a SQLite service binding, a
Cap'n Web capability, a generated typed client, and a Konva canvas that humans
and agents edit through one change set. `services/` holds one small app per
capability area; they all share the same framework shape.

## How an app is shaped

```text
kerpa.config.ts          # optional; conventions cover the defaults
src/
  index.html             # the document the shell serves
  app/
    client.ts            # browser entry: registers elements, starts the app
    lib/
      *.element.ts       # one element per file
      templates/         # *.template.html, compiled by @kerpa/content-mapper
  server.ts              # workerd entry: RPC, cells, API routes
  db/
    migrations/          # NNNN_description.sql
    queries/             # *.sql, typed by @kerpa/sql-mapper
    schema.json          # canonical schema, written by kerpa db schema
  types/                 # generated ambient declarations
workerd.capnp            # generated bindings and module map
```

`kerpa build` writes `build/client.js`, `build/index.html`, `build/server.js`,
`build/tailwind.css` and `docs/`. `kerpa shell` writes the static asset worker,
`workerd.capnp`, and the ambient declarations for the injected text modules.

## The runtime at a glance

```text
                       ┌─────────────────────────────────────────────┐
  Browser              │ workerd                                     │
  ┌────────────────┐   │  ┌───────────────────────────────────────┐  │
  │ @kerpa/core    │   │  │ shell worker (generated)              │  │
  │ elements       │◄──┼──┤ /, /client.js, /tailwind.css,         │  │
  │ @kerpa/store   │   │  │ /config.json, /healthz, assets        │  │
  │ @kerpa/queue   │   │  └──────────────────┬────────────────────┘  │
  │ @kerpa/session │   │                     │ unclaimed routes      │
  │ @kerpa/access  │   │  ┌──────────────────▼────────────────────┐  │
  │ @kerpa/rpc ────┼───┼─►│ server worker (server.entry)          │  │
  └────────────────┘   │  │ @kerpa/backend · @kerpa/sync · RPC    │  │
                       │  └──────────────────┬────────────────────┘  │
                       └─────────────────────┼───────────────────────┘
                                             ▼
                                    SQLite (local) or D1 (deployed)
```

A request reaches the generated shell first. Static routes are answered there;
everything else is handed to the application's server entry unchanged.
`kerpa dev` starts companion services in declaration order, injects their URLs
into bindings, and proxies configured prefixes (including WebSocket upgrades) so
the whole system looks like one origin.

On the client, `@kerpa/core` elements read and patch their own DOM.
`@kerpa/store` holds the normalized cache, `@kerpa/queue` owns outboxed
mutations, `@kerpa/session` and `@kerpa/access` decide what the user may do, and
`@kerpa/rpc` carries typed calls to the server.

## Package map

### Browser runtime

| Package                                        | Role                                                                                                                                                  |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@kerpa/core`](packages/core/README.md)       | `BaseTemplate` → `BaseElement` → `BaseComponent` → `BaseSection` → `BaseLayout` → `BasePage` → `BaseApp`, plus `BaseRouter`, capabilities and events. |
| [`@kerpa/store`](packages/store/README.md)     | Normalized entity cache with optimistic changes, transactions, dirty tracking, snapshots and tag invalidation.                                        |
| [`@kerpa/queue`](packages/queue/README.md)     | Serializable mutation queue with idempotency, backoff, offline gating and dead letters.                                                               |
| [`@kerpa/session`](packages/session/README.md) | Session lifecycle, persisted sign-in, directory hydration and expiry.                                                                                 |
| [`@kerpa/access`](packages/access/README.md)   | Action catalog, role grants, approval thresholds and route/view guards.                                                                               |
| [`@kerpa/auth`](packages/auth/README.md)       | better-auth wrapped as a Kerpa RPC adapter: sign-up, sign-in, sessions, pluggable adapters.                                                           |
| [`@kerpa/rpc`](packages/rpc/README.md)         | Lazy RPC session, envelope decoding, typed calls, cancellation and reconnect.                                                                         |
| [`@kerpa/client`](packages/client/README.md)   | Browser conventions: config discovery, routed RPC sessions, table calls and live element updates.                                                     |
| [`@kerpa/dataset`](packages/dataset/README.md) | Scoped read model: one document per store, hydrated once, replaced on demand, with change events.                                                     |
| [`@kerpa/format`](packages/format/README.md)   | Currency, number, date and text formatting shared by every Kerpa client.                                                                              |

### Server runtime

| Package                                        | Role                                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------ |
| [`@kerpa/backend`](packages/backend/README.md) | Results, database access, table metadata, SQL planners, executors and service bases. |
| [`@kerpa/auth`](packages/auth/README.md)       | better-auth wrapped as a Kerpa RPC adapter: sign-up, sign-in, sessions.              |
| [`@kerpa/sync`](packages/sync/README.md)       | Outbox, cursor, ack window, archival, rescue sweep and the alarm-driven sync cell.   |

### Data and code generation

| Package                                                      | Role                                                                                                                       |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| [`@kerpa/schema`](packages/schema/README.md)                 | Canonical SQLite schema model, DDL parser, introspection and relation graph.                                               |
| [`@kerpa/sql-mapper`](packages/sql-mapper/README.md)         | Convention-based typed `.sql` files, with parameter and row types inferred from SQLite metadata.                           |
| [`@kerpa/content-mapper`](packages/content-mapper/README.md) | Build-time parser and Vite plugin for `*.template.html`, producing typed data and refs.                                    |
| [`@kerpa/generate`](packages/generate/README.md)             | Deterministic emitters for schema modules, table verticals, services, RPC adapters, registries, facades, typed clients and declarative Durable Object / local SQLite apps. |

### Tooling

| Package                                        | Role                                                                                                                               |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| [`@kerpa/cli`](packages/cli/README.md)         | The front door: config, shell and `workerd.capnp`, build/dev/start, types, db, generate, verify/check/fmt/lint/typecheck, desktop. |
| [`@kerpa/testing`](packages/testing/README.md) | `DomHarness` for element tests and the invariant suite behind `kerpa verify`.                                                      |
| [`@kerpa/desktop`](packages/desktop/README.md) | Tauri v2 preset, macOS SDK locator and packaging runner.                                                                           |

## Declarative apps

A `generate.app` block in `kerpa.config.ts` declares entities, ordered
collections, reads, operations, presence, staging, store plumbing and created-once
UI elements. Kerpa generates the Durable Object classes or local SQLite stores,
migrations, Cap'n Web API, typed client, router and policy stubs from that one
declaration. Domain rules stay in created-once policy modules and UI
elements/templates, so developers write schema, domain use cases and interface
code instead of transport and storage plumbing. Choose `runtime:
"durable-object"` for workspace-shared online apps or `"local-sqlite"` for
offline desktop apps.

See [docs/declarative-app-dsl.md](docs/declarative-app-dsl.md) for the full DSL,
policy context and ownership rules.

## How the pieces fit

### From migrations to types

```text
src/db/migrations/*.sql
        │  kerpa db migrate / db schema
        ▼
src/db/schema.json ──► @kerpa/schema ──► @kerpa/generate
                                             │
              ┌──────────────────────────────┼───────────────────────────┐
              ▼                              ▼                           ▼
   backend services and tables      RPC adapters and registries   typed client
              │                              │                           │
              └──────────► workerd server ◄──┘               browser imports
```

`kerpa generate` is deterministic: the same schema and config produce the same
bytes, so `--check` is a reliable CI gate. `.sql` query files follow the same
rule through `@kerpa/sql-mapper`; `kerpa types` writes the ambient declarations
that editors and non-Vite tools read.

### From a click to a row

```text
element event
  └─► BasePage command
        └─► @kerpa/store optimistic change
              └─► @kerpa/queue (idempotent, retryable)
                    └─► @kerpa/rpc typed call
                          └─► server service (@kerpa/backend)
                                └─► Database → SQLite / D1
                                      └─► @kerpa/sync outbox → other clients
```

Every step is a class with one behaviour. The queue can be replayed, the store
can roll back, and the sync cell can acknowledge out of order; none of them know
what the application's rows mean.

### Layering

Dependencies point one way. Each package may import only the packages listed
for it:

| Package                                                                                                                        | May depend on                    |
| ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| `@kerpa/content-mapper`, `@kerpa/schema`, `@kerpa/access`, `@kerpa/queue`, `@kerpa/session`, `@kerpa/format`, `@kerpa/dataset` | nothing internal                 |
| `@kerpa/auth`                                                                                                                  | `backend`                        |
| `@kerpa/core`                                                                                                                  | `content-mapper`                 |
| `@kerpa/store`, `@kerpa/rpc`                                                                                                   | `core`                           |
| `@kerpa/client`                                                                                                                | `core`, `rpc`                    |
| `@kerpa/backend`                                                                                                               | `schema`                         |
| `@kerpa/sql-mapper`, `@kerpa/generate`                                                                                         | `schema`                         |
| `@kerpa/sync`                                                                                                                  | `backend`                        |
| `@kerpa/testing`                                                                                                               | `core`, `content-mapper`         |
| `@kerpa/cli`                                                                                                                   | everything above, plus `desktop` |

Browser-safe runtime packages (`core`, `store`, `queue`, `session`, `access`,
`rpc`, `client`, `dataset`, `format`, and `sync`) never import Node.js built-ins
or a DOM implementation.
`backend` targets SQLite runtimes such as Node.js, workerd, or browsers.
Filesystem parsing and orchestration belong to `generate`, `schema` utilities,
`sql-mapper`, `content-mapper`, `cli`, and `desktop`; the mapper
packages expose browser-safe runtime APIs separately from their Node tooling.

## The CLI is the front door

```bash
kerpa dev            # companion services, proxy, watchers, workerd
kerpa build          # client, HTML, CSS, server worker
kerpa start          # serve the built worker
kerpa shell          # regenerate shell worker, workerd.capnp, declarations
kerpa types          # regenerate template and SQL declarations
kerpa db migrate     # apply local migrations
kerpa db schema      # write src/db/schema.json
kerpa generate       # emit services, RPC, client and schema modules
kerpa verify         # structural invariants
kerpa check          # fmt + lint + verify
```

`kerpa check` is the gate to put in CI. It formats, lints and runs the invariant
suite: template graph, `no-innerHTML`, generated-file freshness, `workerd.capnp`
and `Env` bindings, and cell exports. Projects add their own invariants under
`verify.invariants` in `kerpa.config.ts`. At a repository root, the same command
formats and lints every package and service; invariants apply to the projects
that have templates or a worker.

The CLI wraps Vite+ (`vp`), so projects do not install Vitest, Oxlint, Oxfmt or
tsdown directly. Package-local tests use `vp test`; applications use the `kerpa`
scripts in their `package.json`.

## Repository layout

```text
packages/     the framework, one package per capability
services/     example applications, one per capability area
nix/          devshell, workspace overlay and one package per service
flake.nix     `nix develop`, `nix build .#app`, `nix run .#app`
```

## Design rules

- One behaviour per class, one class per PascalCase file. Shared behaviour lives
  in a base class; stateless helpers are `static`.
- Runtime packages are workerd- and browser-safe. Node.js concerns stay in the
  tooling.
- No application policy in framework source: no product names, table names,
  ports or URLs.
- Generated files are create/rewrite artifacts. `kerpa verify` compares them
  byte-for-byte, and generators emit already-formatted output so `kerpa fmt`
  can never make them stale.
