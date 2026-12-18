# Kerpa Framework Developer Documentation

A local-first, type-safe framework for building SQLite-backed web applications with generated CRUD operations, offline sync, and tenancy awareness.

---

## Overview

Kerpa is a unified framework for building web applications that live entirely on-device with SQLite as the source of truth. It provides:

- **Generated CRUD** - Automatic API layers from SQL schema
- **Offline-first sync** - Durable object-based reconciliation with acknowledgment protocol
- **Type safety** - Full TypeScript inference from schema to runtime
- **Tenancy** - Built-in multi-tenant scoping without custom join keys
- **Security** - Closed action catalog with role-based access control

---

## Where Kerpa Excels

### 1. Full-Stack SQLite Applications with Offline Sync

Kerpa is ideal for applications where data lives locally and must sync to a central backend, such as:

- **POS systems** (Mocho) - Point-of-sale terminals that need to operate offline
- **Retail/inventory apps** - Store terminals that sync when connectivity returns
- **Field service apps** - Sales reps visiting locations with intermittent connectivity
- **Multi-tenant SaaS** - Tenant-scoped data without custom join tables

**Example use case:** A POS system where each store has a local SQLite database, and changes sync to the central tenant sync cell when connectivity is available.

---

### 2. Generated CRUD with Semantic Tables

Unlike ORMs or raw SQL, Kerpa generates services directly from schema files:

```sql
CREATE TABLE todos (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  completed BOOLEAN DEFAULT 0,
  created_at INTEGER DEFAULT unixepoch
);
```

Generates:
- `TodosService` for CRUD operations
- Type-safe inputs and outputs
- Page-aware queries with pagination
- Input validation from schema constraints

**Compared to:**
- **Sequelize/Prisma**: ORMs require model definitions, lose some SQL expressiveness
- **Express + manual API**: Tedious boilerplate, no type safety, no generated CRUD
- **SQLite CLI tools**: No HTTP API layer, no web compatibility

---

### 3. Tenancy Without Join Keys

Kerpa provides `ScopedDataset` for multi-tenant read models where each scope (store/tenant) has one row:

```ts
const data = new ScopedDataset<StoreData>({
  scope: () => session.storeId,
  empty: (storeId) => ({ storeId, products: [], orders: [] }),
  load: (storeId, signal) => api.loadDataset(storeId, signal),
});

data.subscribe(() => render());
await data.hydrate();
```

**Compared to:** Custom join table patterns that require additional schema complexity.

---

### 4. Out-of-the-Box Sync Primitives

Kerpa's `@kerpa/sync` package provides production-grade synchronization:

```ts
const cell = new SyncCell(ctx, storage, feed, transport, { peer: "edge" });
await cell.arm();
```

Features:
- **Outbox pattern** - Append domain writes to outbox atomically
- **Cursor-based ordering** - Sequence numbers prevent lost updates
- **Acknowledgment protocol** - Server confirms receipt before client commits
- **Archival and pruning** - Move acknowledged events to object storage
- **Rescue sweep** - Re-arm cells with backlog automatically

**Compared to:** Implementing sync from scratch (outbox, cursors, acknowledgment, archival, alarm scheduling).

---

### 5. Closed Action Catalog + Access Control

Kerpa's `@kerpa/access` provides a closed set of actions with role-based grants:

```ts
const actions = new ActionCatalog().defineMany({
  "orders.read": { group: "orders" },
  "orders.refund": { group: "orders", label: "Refund" },
});

const grants = new RoleGrants()
  .grant("cashier", ["orders.read"])
  .grant("manager", ["orders.read", "orders.refund"]);

access.decide(principal, "orders.refund", 1500);
// Returns: { allowed: true, requiresApproval: true }
```

Features:
- **Fail-closed** - Unknown actions are denied (typos can't bypass security)
- **Approval thresholds** - Amount-based approval requirements
- **Route/view guards** - Built-in navigation and UI guards
- **No implicit permissions** - All permissions must be explicitly granted

**Compared to:** Policy-as-code patterns like Casbin or OPA that require additional runtime logic.

---

### 6. RFC 9457 Problem Documents + Result Type

Kerpa provides a typed error boundary pattern:

```ts
const result = await service.call({ id: "prod_123" });

if (result.ok) {
  return HttpResponse.json(result.value);
} else {
  return HttpResponse.problem(result.problem);
}
```

Features:
- **No throwing across boundaries** - `Result<T>` wraps success/failure
- **Problem documents** - RFC 9457 compliant error responses
- **Guard wrapping** - Converts throws to problems automatically
- **HTTP serialization** - Built-in `application/problem+json` encoding

**Compared to:** Throwing exceptions across async boundaries (hard to serialize for RPC).

---

### 7. Typed SQL Modules + Planner Pattern

Kerpa generates validated SQL planners that work with typed `.sql` modules:

```ts
import { planner } from "./planner.ts";

const plan = planner.insertPlan(table, { title: "Hello" });
if (!plan.ok) throw new Error(plan.problem.detail);

const saved = await db.get(plan.value.sql, plan.value.args);
```

**Compared to:** Raw SQL strings where validation happens at runtime rather than compile time.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                        Client App                            │
│  ┌────────────────┐    ┌──────────────────────────────────┐ │
│  │   ScopedDataset│    │     Generated CRUD Services      │ │
│  │   (Offline)    │    │   (Read/Write API Layer)         │ │
│  └────────────────┘    └──────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
                             ↓ HTTP/POST
┌─────────────────────────────────────────────────────────────┐
│                    Generated RPC Workers                      │
│  ┌────────────────────────────────────────────────────────┐  │
│  │    TenantSyncCell (Durable Object Scheduler)           │  │
│  │    ┌──────────────┐         ┌──────────────────────┐   │  │
│  │    │ OutboxStore  │◄───────►│ SyncCell            │   │  │
│  │    └──────────────┘         └──────────────────────┘   │  │
│  └────────────────────────────────────────────────────────┘  │
├───────────────────────────────────────────────────────────────┤
│                     Backend Kernel (`@kerpa/backend`)         │
│  ┌──────────────────────────────────────────────────────────┐ │
│  │  Result<T> | ProblemFactory | Guard | Database Wrapper  │ │
│  │  TableService | UseCase | CellBase                       │ │
│  └──────────────────────────────────────────────────────────┘ │
├───────────────────────────────────────────────────────────────┤
│                        SQLite                                 │
│  ┌──────────────────────────────────────────────────────────┐ │
│  │   Source of truth                                        │ │
│  │   - Schemas, migrations, seeds                          │ │
│  │   - Generated CRUD services                            │ │
│  │   - Sync cell (Durable Object)                          │ │
│  └──────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

---

## Key Packages

### `@kerpa/backend`
The backend kernel shared by generated services. Provides:
- Result type and ProblemFactory (RFC 9457)
- Guard pattern that converts throws to problems
- Database wrapper with typed queries
- TableService, UseCase, CellBase base classes

### `@kerpa/sync`
Outbox-based sync with acknowledgment protocol:
- Outbox/Archive/Rescue patterns
- Cursor-based ordering
- Alarm-driven retry scheduling
- SyncCell for coordination

### `@kerpa/dataset`
Scoped read model for tenancy:
- One document per scope (tenant/store)
- Lazy empty document, one fetch per scope
- Synchronous access by page elements

### `@kerpa/access`
Closed action catalog with access control:
- ActionCatalog with fail-closed semantics
- RoleGrants with additive permissions
- ApprovalPolicy with amount thresholds
- RouteGuard and ViewGuard

### `@kerpa/queue`
Durable mutation queue for background jobs:
- Mutation records in a separate queue table
- Processed-by-scope deduplication
- Worker-based execution

---

## Declarative Apps (Durable Objects and Local SQLite)

The `generate.app` block in `kerpa.config.ts` is the application DSL. Instead of
hand-writing Durable Objects, collections, presence, staging, RPC roots and
clients, declare them once:

```ts
generate: {
  runtime: "durable-object", // or "local-sqlite"
  app: {
    entities: [{ table: "notes", revisionColumn: "revision" }],
    collections: [{ name: "notes", entity: "notes" }],
    reads: [{ name: "snapshot", collection: "notes", entity: "notes", includePresence: true, includeStaging: true }],
    operations: [{ name: "createNote", kind: "create", entity: "notes", idPrefix: "note", stage: "note" }],
    presence: {},
    staging: {},
  },
}
```

The generator then owns the paths developers should not hand-maintain:

- `src/do/` entities, collections, presence and staging for `durable-object`, or
  the local database driver/server for `local-sqlite`;
- idempotent SQL migrations, table metadata, planner and validation modules;
- `src/app-api.generated.ts` (Cap'n Web root), `src/app-client.generated.ts`,
  `src/app-router.generated.ts`, optional generated store plumbing and the
  Worker entry.

Developers own the created-once seams:

- **Domain policy** in `src/policy/*.ts`: custom operations, read transforms and
  entity methods. Policy functions receive `AppPolicyContext` with `entity()`,
  `collection()`, `presence()`, `staging()`, `key()`, `now()` and `clientId()`.
  Set `policyModule` on an operation to delegate even standard CRUD to policy.
  This is where note validation, revision rules, cross-object compensation, feed
  sanitisation and desktop staging payloads live.
- **UI elements and templates** declared under `app.ui.elements`. They are
  created once as minimal scaffolds; use `template: false` to preserve an
  existing element and markup.
- **Facades** `src/api.ts` and `src/client.app.ts`, where project-specific
  getters or overrides belong.

Presence and staging are declared features, not hand-written Durable Objects:
`presence: {}` emits join/heartbeat/leave/list with leases and defaults;
`staging: {}` emits page/ack/sunset with upserted records that preserve pulled
state when the payload is unchanged. Operations can stage results with `stage:
"note" | "deleted"`.

Both wabebe apps use this model: `desktopApps/noteman` targets `local-sqlite`,
and `webApps/noteboy` targets `durable-object` with policy-owned note/feed
operations preserving its previous UI and staging contracts.

See [declarative-app-dsl.md](./declarative-app-dsl.md) for the complete DSL
reference.

## Generated vs. Handwritten (Current Status)

From [production-readiness.md](./production-readiness.md):

### Fully Generated (Schema-derived)
- CRUD services (`TableService`, `ReadService`, `NewRow` types, `Input` types)
- Outbox store with DDL (schema generation)
- Table metadata and planners
- Database wrapper bindings

### Handwritten Once (Keep per application)
- Capabilities list in `kerpa.config.ts`
- Custom screen templates (`screen/`)
- Policy: `policy/actions.json`, `policy/grants.json`, `policy/approvals.json`
- Normalisers (`normaliser/`)
- Migrations, seeds, and schema files

**Goal:** A full application built from "schema + a few handwritten-once files" rather than thousands of lines of custom CRUD.

---

## Target Use Cases

### Ideal For:
1. **POS/Retail systems** - Terminal devices that need offline operation with eventual sync
2. **Field service apps** - Sales reps visiting locations with intermittent connectivity
3. **Multi-tenant SaaS** - Tenant-scoped data without custom join keys
4. **Inventory management** - Store-level inventory tracking with central reconciliation
5. **Local-first web apps** - Apps that live primarily on-device

### Less Suitable For:
1. **Real-time multiplayer games** - No built-in WebSocket sync (would need custom implementation)
2. **Event-driven microservices** - No message broker, only RPC workers
3. **High-concurrency APIs** - SQLite is the source of truth, not suitable for massive reads

---

## Quick Start

```bash
kerpa create todo-app
cd todo-app
pnpm install

# Edit schema
vim src/db/migrations/0001_todos.sql

# Generate services and screens
kerpa generate all

# Verify everything links correctly
kerpa verify

# Run worker + browser app
pnpm dev
```

---

## Pattern Summary

### The Local-First Stack

1. **Define schema** - SQL migrations in `src/db/migrations/`
2. **Configure capabilities** - List of services in `kerpa.config.ts`
3. **Generate CRUD** - Services, types, and screens from schema
4. **Build policy** - Handwritten access control rules
5. **Implement sync** - Write your transport (HTTP/WebSocket)
6. **Run app** - Worker serves RPC API, client app talks via POST

### The Sync Loop

```
1. Domain write → Append to outbox (atomic batch)
2. SyncCell receives notification → Pull pending events
3. Transport sends events → Server acknowledges last sequence
4. Outbox deletes acked events OR moves to archive
5. Alarm fires after N seconds or retry policy
6. Rescue sweep re-arms cells with backlog
```

### The Access Decision

```
1. Route/view requires action (e.g., "orders.refund")
2. Check principal roles against grants (additive)
3. If allowed, decide amount threshold → approval needed?
4. Guard returns: { allowed: true, requiresApproval: true }
5. UI shows locked state or redirect to approval workflow
```

---

## Migration from Mocho

See [migration-from-mocho.md](./migration-from-mocho.md) for how existing Mocho code maps to the new generated layout.

The goal is that Mocho can be rebuilt from:
- Schema files (65 `.sql` queries, 6 migrations)
- `kerpa.config.ts` (inline capabilities list)
- A handful of handwritten files (policy, normalisers, custom screens)

Everything else is generated from the schema.

---

## Production Readiness

See [production-readiness.md](./production-readiness.md) for detailed gap analysis. Below is a summary:

### What's Generated (Schema-derived)
- CRUD services, table metadata, RPC adapters, typed clients
- Validators and input DTOs from schema constraints
- Server-side read models (DatasetDescriptor → loader + client bundle)
- Auth directory + PIN flow + per-operation guards
- Outbox/sync cell with DDL, rescue route, archive tables
- Worker entry, routes, bindings, capnp interface
- CRUD screens (list/detail/form) with wired clients and tests

### What's Handwritten Once (Keep per application)
The schema describes **shape**, not **behavior**:

| Area | Why it can't be schema-derived | Mocho example |
|------|-------------------------------|---------------|
| **Policy** | A `sales` table doesn't say how to price, when discount needs approval, or which stock movement is legal | `policies/`, `capabilities/` with pricing/stock/approval rules |
| **Read models** | A store dataset is a projection over dozens of tables, deciding what the till needs in what shape | `store_dataset.ts` (1,236 lines) |
| **Auth flow** | Schema can store users/PIN hashes, but not directory shape, sign-in flow, session scope | `Directory`, `Pin`, `PinSessions` implementation |
| **Sync protocol** | Outbox + cursor works generically, but page/ack/backoff/archive and cell wiring are domain choices | SyncCell + sweep route in app code |
| **Screens/UI** | There's no schema for layout, interaction, or which fields a cashier sees | Full browser app (~23,900 lines) |
| **Deployment topology** | One worker + external DB process + disk-backed DO + systemd timer is an operational choice | `workerd.capnp`, `bin/pos-backend` launcher, Nix packaging |

### Current Status (P0-P2 priorities)

From [production-readiness.md](./production-readiness.md):

| Priority | Item | Status | Notes |
|----------|------|--------|-------|
| P0.1 | Schema-derived validation and contracts | **Landed** | Validators + `ValidationEmitter` generate per-table validators |
| P0.2 | Server-side auth, scoping, authorization | **Landed (flow)** | `@kerpa/auth` ships Directory, Pin, PinSessions; scoping generated |
| P0.3 | Multi-tenant scoping | **Landed** | Scoped query/create/update + scoped client generated |
| P0.4 | Server-side read models | **Landed** | Datasets generate typed loaders (server + browser) |
| P0.5 | Production Worker composition | **Landed** | Routes, scheduled/cells, scope resolver, graceful close all emitted; capnp extended for external services/disks |
| P0.6 | Sync cell genericization | **Landed** | Outbox/cursor/archive tables, feed, cell, migration DDL generated |
| P0.7 | Migration/seed/fixture tooling | **Mostly landed** | `db migrate`, `db schema`, `db check` exist; automatic rollback and fixtures need work |
| P0.8 | Generated screens and admin CRUD | **Landed** | ScreenEmitter creates list/detail/form wired to client |
| P0.9 | Publishing and distribution | **Landed** | MIT-licensed, `publishConfig`, `dist` exports; `kerpa create` pins versions (not yet on registry) |
| P1.10 | Capability manifest ergonomics | **Landed** | `defineCapability()` with duplicate-method checks |
| P1.11 | Mutation generation + authorization | **Landed** | MutationEmitter creates use cases; transport still hides raw exec |
| P1.12 | Test scaffolding | **Landed** | Table-service/client harnesses generated (DomHarness + invariants) |
| P1.13 | Deployment recipes | **Landed** | Cloudflare/workerd/docker/nix/systemd targets emitted |
| P1.14 | Observability/operations | **Partial** | Ops screens scaffolded; server-side metrics/audit/backup runs need app code |
| P1.15 | Generated router for dotted paths | **Landed** | Client path router emitted from API surface |
| P1.16 | Object storage adapters | **Landed** | Memory, R2/S3-over-HTTP, filesystem archive sinks |
| P1.17 | Offline/PWA + schema upgrades | **Landed** | Service worker + manifest + fingerprint cache; client schema migration |
| P2.18 | Internationalization/formating | **Landed** | Per-locale catalogs + locale-aware number/money/date/list formatting |
| P2.19 | Admin/ops screens | **Landed** | Migrations/sync/backups/errors screens generated |
| P2.20 | Migration guide | **Landed** | `migration-from-mocho.md` documents the mapping |
| P2.21 | Built-in normalisers/validators | **Partial** | Validators comprehensive; normaliser tags remain configurable but built-in set unchanged |

### The Honest Summary

The current state of Kerpa:

> "Generates the whole-app structure from a schema and `kerpa.config.ts`, and the application writes the business policy, the product UI, and the deployment topology."

What remains are **narrow** gaps:
- **P0.7**: Migration rollback and fixture loading
- **P1.14**: Server-side observability primitives (metrics/audit/backup)
- **P2.21**: More built-in normalisers (phone, money, dates, enums)

### The Target

A realistic "schema plus a few files" application looks like:

```text
schema + migrations          # tables, indexes, views
kerpa.config.ts              # policy, auth, sync, screens, deploy
capabilities/*.ts            # domain operations (pricing, stock, approvals…)
screens/*.ts                 # custom screens beyond generated CRUD
```

Everything else should be generated or configured. The handwritten files remain are **decisions only the application can make**: pricing rules, stock invariants, approval thresholds, reconciliation logic, custom UI, and deployment topology.

---

## Design Principles

1. **SQL is truth** - Schema constraints drive validation; no business logic in SQL
2. **Fail-closed security** - Unknown actions are denied; typos can't bypass access control
3. **Closed set of primitives** - Only what's needed for local-first sync + RPC API
4. **Generated CRUD, handwritten policy** - Reproducible services from schema, customized rules kept once
5. **No implicit permissions** - All grants must be explicit; `*` is the only wildcard
6. **Type-safe boundaries** - Result type wraps all async operations to prevent thrown errors across RPC

---

## Further Reading

- [Fullstack Todo](./fullstack-todo.md) - Build a minimal Todo app end-to-end
- [Migration from Mocho](./migration-from-mocho.md) - Mapping existing code to generated layout
- [Production Readiness](./production-readiness.md) - Gap analysis and status
