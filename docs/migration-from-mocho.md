# Migrating Mocho to the generated layout

This guide maps the current Mocho layout (`services/pos-backend`,
`services/pos-app`) onto what Kerpa generates today, and orders the moves so the
app keeps running at every step.

It assumes the target described in [production-readiness.md](./production-readiness.md#what-schema-plus-a-few-files-should-mean):
a schema, migrations, a `kerpa.config.ts`, and a handful of created-once
handwritten files — capabilities, custom screens, and policy. Everything else is
generated.

## Where Mocho is today

| Area                | Mocho now                                                                 | Source of truth        |
| ------------------- | ------------------------------------------------------------------------- | ---------------------- |
| Schema              | `src/db/schema.json`, 6 migrations, 65 `.sql` queries                     | `src/db/`              |
| Config              | `kerpa.config.ts` with an inline `generate.capabilities` list              | project root           |
| Generated tables    | `src/services/<table>/` (497 files), `registry.generated.ts`               | `kerpa generate`       |
| Generated transport | `api.generated.ts`, `client.generated.ts`, `rpcs/queries.generated.ts`     | `kerpa generate`       |
| Policy              | `src/domains/policies/*.ts`                                                | handwritten            |
| Capabilities        | `src/domains/capabilities/*.ts` + `src/use_cases/capabilities/*.ts`        | handwritten            |
| Latent writes       | `src/use_cases/queries/mutations_*.ts`                                     | handwritten            |
| Read model          | `src/domains/capabilities/store_dataset.ts` (1,236 lines)                  | handwritten            |
| Auth                | `src/domains/capabilities/authentication.ts` (directory + PIN)             | handwritten            |
| Sync                | `src/domains/capabilities/sync*.ts`, `src/cells/sync.cell.ts`              | handwritten            |
| Worker              | `src/index.ts`, `workerd.capnp`, `bin/pos-backend`                         | handwritten            |
| Ops scripts         | `scripts/db/*`, `scripts/smoke-sync.mjs`, systemd rescue timer             | handwritten            |
| Front end           | `src/features/**`, `src/app/**` (~23,900 lines, 136 templates)             | handwritten            |

The generated table layer already matches. The work is to move config from
hand-rolled loops to declarative manifests, then delete the code the manifest
replaces.

## The target config

```ts
// kerpa.config.ts
import { defineConfig } from "@kerpa/cli";

export default defineConfig({
  db: { migrations: "src/db/migrations" },
  schema: { json: "src/db/schema.json", sql: ["src/db/migrations"] },
  generate: {
    // one entry per concern, described below
    scoping: { column: "store_id", required: true },
    validators: {},
    datasets: [],
    sync: {},
    screens: [],
    worker: {},
    opsScreens: {},
    pwa: {},
    i18n: {},
    deployment: {},
    tests: {},
    capabilities: [],
    blockedWrites: {},
  },
});
```

`scoping`, `datasets`, `sync`, `worker`, `opsScreens`, `pwa`, `i18n`,
`deployment`, and `tests` are the P0/P1/P2 additions; each replaces a class of
handwritten Mocho code.

## Step 1 — scoping (P0.3)

Add one line and the generated services, planners, and client become
store-scoped. A caller cannot read another store's rows by forgetting a filter.

```ts
generate: {
  scoping: { column: "store_id", required: true },
}
```

Then delete per-capability `store_id` filters that only exist to be safe. Keep
the ones that are business rules, not scoping.

## Step 2 — validation (P0.1)

The planner validates column type and nullability. Business shape lives in the
schema-derived validator manifest, not in `src/domains/validations/input.ts`.

```ts
generate: {
  validators: {
    products: { name: { minLength: 1, maxLength: 80 }, price: { min: 0 } },
    sales: { /* … */ },
  },
}
```

`kerpa generate validation` writes `productsFields` / `validateProducts` and
merges these rules with the column rules. Move each rule out of
`validations/input.ts` and `validations/limits.ts`; the function bodies that
remain are the cross-field rules the schema cannot express.

## Step 3 — read model (P0.4)

`store_dataset.ts` is a projection, not a table. Declare it as a dataset and let
Kerpa generate the server loader, the typed document, and the client loader.

```ts
generate: {
  datasets: [
    {
      name: "Store",
      scopeColumn: "store_id",
      sources: [
        { key: "products", table: "products", orderBy: "name" },
        { key: "stockLevels", table: "stock_levels" },
        { key: "settings", table: "settings" },
        // …one source per table the till hydrates
      ],
    },
  ],
}
```

`kerpa generate dataset` writes `store.generated.ts` (the definition and
`StoreDocument`) and a created-once `store.client.ts` built on
`@kerpa/dataset`'s `ScopedDataset`. The 1,236-line projection collapses to the
source list plus whatever computed fields stay in the created-once file.

## Step 4 — sync (P0.6)

`@kerpa/sync` already holds the outbox, cursor, ack window, archive sink, and
rescue sweep. Declare the cell and the generated tables replace
`src/cells/sync.cell.ts`, the hand-written outbox tables, and
`sync_cursor` wiring.

```ts
generate: {
  sync: { name: "sync" },
}
```

`kerpa generate sync` writes `src/db/sync.generated.ts`, the outbox/cursor
migration, and `src/cells/sync.cell.ts` with arm/disarm/status/read-page. The
capability methods stay in `capabilities/sync.ts`; the table management does not.
Keep the `blockedWrites` entries for `outbound_events`, `inbound_events_seen`,
`outbound_event_archives`, and `sync_cursor`.

## Step 5 — capabilities (P1.10)

Replace the inline `generate.capabilities` objects with `defineCapability`, so a
method whose `operation` is not exported by its module fails to typecheck
instead of failing at generation time.

```ts
// src/capabilities/sale.ts
import { defineCapability } from "@kerpa/generate";

export const saleCreate = defineCapability<typeof import("../domains/capabilities/sale_create.ts")>({
  name: "SaleCreate",
  getter: "saleCreate",
  module: "src/domains/capabilities/sale_create.ts",
  methods: [
    {
      method: "create",
      operation: "createSale",
      runtime: true,
      resultType: { module: "src/domains/capabilities/sale_create.ts", name: "SaleCreateResult" },
    },
  ],
});
```

`defineCapabilities([...])` does the same for the whole manifest. See
`packages/generate/test/CapabilityManifest.test.ts` for the shape.

## Step 6 — mutations (P1.11)

Mocho's `use_cases/queries/mutations_*.ts` are writes hidden from generic CRUD.
`kerpa generate mutation <name>` scaffolds a mutation use case with an explicit
authorization hook, so the write path is first-class rather than a query-module
side channel. Migrate one `mutations_*` file at a time; each becomes a mutation
with a named guard.

## Step 7 — worker composition (P0.5)

The generated worker serves `/api` only. Mocho's `src/index.ts` adds the
`/__internal/sweep` route, cell exports, and WebSocket-aware `db.close()`. Declare
those instead of hand-writing the entry:

```ts
generate: {
  worker: {
    routes: [{ path: "/__internal/sweep", method: "POST" }],
    cells: [{ className: "SyncCell", module: "src/cells/sync.cell.ts" }],
    closeDatabase: true,
  },
}
```

The generated entry keeps the sweep route and the graceful close; the rescue
sweep itself stays in `capabilities/sync_rescue.ts`. Declare the runtime
topology in `shell` so `workerd.capnp` is generated rather than maintained by
hand:

```ts
shell: {
  services: [{ name: "pos-db", address: "127.0.0.1:5174" }],
  disks: [{ name: "outbox-archive", writable: true }],
  outbound: { allow: ["public", "private", "local"] },
  durableObjectStorage: "doDisk",
  secrets: ["FLAGSHIP_URL", "FLAGSHIP_TOKEN", "SWEEP_TOKEN"],
  bindings: [
    { name: "POS_DB", type: "service", value: "pos-db" },
    { name: "OUTBOX_ARCHIVE", type: "service", value: "outbox-archive" },
  ],
  cells: [{ className: "SyncCell", uniqueKey: "mocho:SyncCell" }],
}
```

## Step 8 — screens (P0.8, P2.19)

Two layers:

1. **Admin CRUD.** `kerpa generate admin` writes a list/detail/form screen per
   table, wired to the generated client. Use these for the back-office surfaces
   (staff, suppliers, settings) so those pages stop being handwritten.
2. **Operational screens.** `kerpa generate ops` scaffolds migrations, sync
   health, backups, and error-log screens reading the client's ops surface.

The POS surfaces (sell, checkout, receipts, reconciliation) stay handwritten —
they are the product. Keep them under `src/features/` and mount them alongside
the generated ones.

## Step 9 — offline, i18n, and client schema (P1.17, P2.18)

```ts
generate: {
  pwa: { name: "Mocho", shortName: "Mocho", cacheName: "mocho" },
  i18n: { locales: ["en", "sw"], fallback: "en" },
}
```

- `kerpa generate pwa` writes `public/manifest.webmanifest` and `src/sw.ts`. The
  service worker caches the shell and never caches `/api`; the cache name carries
  the schema fingerprint, so a schema change evicts the stale shell.
- `kerpa generate i18n` writes one created-once catalog per locale plus a
  bootstrap `I18n` instance. Move UI strings into the catalogs; the runtime lives
  in `@kerpa/format` (`I18n.t`, `I18n.p`, `I18n.negotiate`).
- On the client, wrap cache reads with `ClientSchema` from `@kerpa/client`: give
  it the build's schema version and one `SchemaUpgrade` per breaking change, and
  call `migrate(serverVersion)` before trusting the hydrated cache.

## Step 10 — tests, deployment, and scripts (P1.12, P1.13)

- `kerpa generate tests` writes table-service, router, and client test
  scaffolds. Replace `scripts/db/check.mjs`, `relations-cli.mjs`, and the
  smoke scripts with the generated coverage plus `kerpa check`.
- `kerpa generate deploy` writes recipes (Cloudflare, Docker, …). Keep
  `bin/pos-backend` only for the flags the recipe does not cover; the goal is
  that the recipe is the source of truth.
- Move `scripts/db/seed.mjs` to `src/db/seeds` and run `kerpa db seed`.
  Fixture loading is not generated yet (P0.7), so keep `fixtures.sql` with the
  seed files or a project script until it lands.

## What stays handwritten

After the moves above, the handwritten set is the decisions only Mocho can make:

- `domains/policies/*` — pricing, stock invariants, approval thresholds,
  reconciliation rules;
- `domains/capabilities/*` — the operation bodies the manifest points at;
- the POS feature screens and their templates;
- external integrations (flagship transport, file archive, M-Pesa);
- the deployment topology and secrets.

Everything else — table verticals, validators, scoped queries, the store read
model, the sync cell, the worker entry, CRUD and ops screens, and the tests
around them — is generated or configured.

## Checklist

1. `scoping` set; per-capability `store_id` filters that only enforce scoping deleted.
2. `validators` covers `validations/input.ts` and `validations/limits.ts`.
3. `datasets` reproduces the store read model; `store_dataset.ts` shrinks to computed fields.
4. `sync` reproduces the cell and the outbox/cursor tables; `blockedWrites` kept.
5. `capabilities` moved to `defineCapability`.
6. `mutations_*` files migrated to generated mutations with guards.
7. `worker` declares the sweep route, cells, and graceful close; `workerd.capnp` generated.
8. Admin CRUD and ops screens generated; POS screens mounted beside them.
9. `pwa` and `i18n` generated; client uses `ClientSchema`.
10. Generated tests and deploy recipes replace the `scripts/` stand-ins.
11. `kerpa generate --check` is clean in CI.

Until steps 1–7 land, run the generated layer beside the handwritten one: keep
Mocho's capabilities as the operation bodies, point the manifest at them, and
delete the code each manifest entry replaces. The app keeps running throughout.
