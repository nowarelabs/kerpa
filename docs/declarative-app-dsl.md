# Declarative App DSL

Kerpa can build a complete application surface from one declaration in
`kerpa.config.ts`. The schema describes tables. The `generate.app` block
describes the application: which tables are entities, which ordered collections
index them, which reads the browser needs, which writes exist, whether presence
and staging are part of the app, and which files belong to the developer.

The framework generates the mechanical layers:

- Durable Object classes and local SQLite stores backed by `EntityStore`,
  `CollectionStore`, `PresenceStore` and `StagingStore`;
- idempotent SQL migrations and the canonical schema/planner/table metadata;
- the Cap'n Web API root, the typed app client, the path router and the store
  plumbing;
- created-once facades, domain policy stubs, UI element shells and templates.

Application developers own the domain rules and the interface. In a typical
project that means editing the created-once policy module, the UI elements and
templates, and the schema SQL. Everything else is regenerated.

## Minimal declaration

```ts
import { defineConfig } from "@kerpa/cli";

export default defineConfig({
  generate: {
    runtime: "durable-object",
    include: ["notes"],
    codecs: { notes: { tags: "json", favorited: "boolean" } },
    types: { notes: { tags: "string[]", favorited: "boolean" } },
    updatedAt: { notes: "updated_at" },
    app: {
      entities: [
        {
          table: "notes",
          className: "Note",
          revisionColumn: "revision",
          seeds: [{ name: "note-welcome", rows: [{ id: "note-welcome", title: "Welcome" }] }],
        },
      ],
      collections: [
        { name: "notes", className: "Notebook", entity: "notes", seed: ["note-welcome"] },
      ],
      reads: [
        {
          name: "snapshot",
          collection: "notes",
          entity: "notes",
          limit: 50,
          includePresence: true,
          includeStaging: true,
          rowsKey: "notes",
          path: "app.snapshot",
        },
        {
          name: "notesPage",
          collection: "notes",
          entity: "notes",
          page: true,
          rowsKey: "notes",
          path: "app.notesPage",
        },
      ],
      operations: [
        {
          name: "createNote",
          kind: "create",
          entity: "notes",
          collection: "notes",
          idPrefix: "note",
          stage: "note",
          path: "note.create",
        },
        {
          name: "updateNote",
          kind: "update",
          entity: "notes",
          stage: "note",
          path: "note.update",
        },
        {
          name: "deleteNote",
          kind: "delete",
          entity: "notes",
          collection: "notes",
          stage: "deleted",
          path: "note.delete",
        },
        {
          name: "stageFeed",
          kind: "custom",
          policyExport: "stageFeed",
          path: "feed.stage",
          retry: true,
        },
      ],
      presence: {},
      staging: {},
      ui: {
        elements: [
          { tag: "note-card", title: "Note Card" },
          { tag: "noteman-app", file: "src/elements/App.js", template: false },
        ],
      },
    },
  },
});
```

`generate.runtime` selects the target:

| Runtime | Storage | Generated surface |
| --- | --- | --- |
| `"durable-object"` | One Durable Object (SQLite) per entity/collection, plus presence and staging objects | `src/do/*`, `src/app-api.generated.ts`, `src/app-client.generated.ts`, `src/app-router.generated.ts`, `src/worker.ts`, migrations |
| `"local-sqlite"` | One local SQLite database reached over the loopback HTTP driver | `src/app-api.generated.ts`, `src/services/database.generated.ts`, `scripts/serve-db.ts`, `src/worker.ts`, reference schema |
| `"worker"` (default) | Legacy table/service generation, no declarative app surface | table verticals, RPC adapters, typed client |

Both declarative targets expose the same RPC methods, client calls and created-once
policy module. Presence and staging are Durable Object features and are rejected
by `local-sqlite`. Local apps also reject staged operations and entity policy
methods, and reads cannot include collections, presence or staging.

## Entities

Each `entities` entry turns an included schema table into a generated entity:

```ts
{
  table: "notes",
  className: "Note",            // defaults to PascalCase(table)
  identity: "identity",         // "identity" (one object per id) or "singleton"
  singletonName: "notes",       // logical object name for singleton identity
  revisionColumn: "revision",   // bumped when an update changes a value
  updatedAtColumn: "updated_at",
  migrationFile: "src/db/migrations/notes.sql",
  seeds: [{ name: "note-welcome", rows: [{ id: "note-welcome", title: "Welcome" }] }],
  toggles: [{ flagColumn: "favorited", countColumn: "favorite_count" }],
  methods: ["archive"],         // extra DO methods delegated to policy
}
```

Generated entity objects wrap `EntityStore`:

- `state()` returns the decoded row or `null`;
- `create(input)` is idempotent via `INSERT OR IGNORE` and returns the existing row
  on retry;
- `update(patch)` normalises the patch, applies revision/timestamp rules and only
  writes when a value actually changes;
- `delete()` returns the removed row;
- `toggle(flag, count?)` flips a boolean column;
- seeds run once behind a durable `_kerpa_seeds` flag.

Normalisers and defaults come from the existing generate config (`normaliser`,
`normaliserTags`, `defaults`, `codecs`, `types`) and are written into the
generated table metadata. SQL migrations for Durable Objects are idempotent
(`CREATE TABLE IF NOT EXISTS`) and carry SQL `--` comments so they can run on
every wake-up.

`methods` adds created-once policy exports in `src/policy/<entity>.ts`; the
generated Durable Object delegates those methods to the policy and passes an
`EntityPolicyContext` with `db`, `table`, `planner`, `store`, `id` and `now`.

## Collections

Collections are ordered id indexes stored in their own object:

```ts
{
  name: "notes",
  className: "Notebook",
  entity: "notes",
  seed: ["note-welcome"],
  pageSize: 50,
}
```

`CollectionStore` exposes `page({ limit, offset })`, `all()`, `add(id)` (idempotent
and does not move an existing entry), `remove(id)` and `hide(id)`. Several
collections can share the default `Index` class; explicit class names must be
unique.

## Reads

A read pages a collection and resolves the entity rows:

```ts
{
  name: "snapshot",
  collection: "notes",       // required on the Durable Object target
  entity: "notes",
  limit: 50,
  rowsKey: "notes",          // response property for rows; defaults to camelCase plural
  page: false,               // true -> page-shaped response without snapshot extras
  includePresence: true,
  includeStaging: true,
  includeCollections: { archived: "archive" },
  transform: false,
  retry: true,
  path: "app.snapshot",
  // local-sqlite direct table read options:
  orderBy: { column: "updated_at", direction: "desc" },
  where: {},
}
```

A Durable Object read response always includes the rows, `hasMore`, `nextOffset`
and `total`. `includePresence`, `includeStaging` and `includeCollections` add
their sections. A local SQLite read queries the table directly and supports
`orderBy` and `where`.

When `transform: true`, the generated API calls
`transform<PascalReadName>(context, value)` from the created-once `src/policy/app.ts`
after building the result. Use it to map storage rows (snake_case columns) onto a
client/UI shape when the client should not do that mapping itself.

## Operations

Operations describe writes on the root API:

```ts
{
  name: "createNote",
  kind: "create",             // create | update | delete | toggle | read | custom
  entity: "notes",            // required unless kind is "custom" or policyModule is set
  collection: "notes",        // optional linked collection for create/delete compensation
  idPrefix: "note",           // create idempotency prefix
  stage: "note",              // "note" | "deleted" | "none"
  method: "archive",          // DO method for toggle/custom delegation
  policyModule: "src/policy/app.ts",
  policyExport: "createNote", // defaults to operation.name
  idField: "id",              // input property carrying the target id
  idempotencyField: "id",
  retry: true,
  compensate: true,
  path: "note.create",
}
```

Without a `policyModule`, generated CRUD handles the common path:

- `create` generates a client id (`<idPrefix>-...`), writes the entity, adds the
  collection entry and can stage the result;
- `update` patches by `idField` and fails with `notFound` when missing;
- `delete` removes the entity, removes the collection entry and can stage a
  tombstone;
- `toggle` calls the entity method;
- `custom` always delegates to `policyExport`.

Setting `policyModule` (or using `kind: "custom"`) delegates the whole operation
to a created-once function:

```ts
export async function createNote(
  context: AppPolicyContext,
  input?: unknown,
): Promise<Result<unknown>> {
  // validate, normalise, write via context.entity(...), link a collection,
  // stage for desktop sync, and return Results.ok(...)
}
```

`AppPolicyContext` exposes:

- `workspace` (sanitised workspace token) and `key(identity)` for object names;
- `now()` and `clientId(prefix, raw)` for timestamps and idempotent ids;
- `entity(table, id)` and `collection(name)`;
- `presence()` and `staging()` when those targets are declared;
- on `local-sqlite`, `db` and an entity facade over `EntityStore`.

The generated client still emits typed method signatures from the operation
declaration, so policy methods stay typed at call sites.

## Presence

`presence: {}` adds a leased presence object and four API methods:

```ts
presenceJoin({ session, name, color, noteId })
presenceHeartbeat({ session, noteId })
presenceLeave({ session })
presenceList()
```

`session` is required for joins (trimmed to 96 characters; a missing session
returns `MISSING_REQUIRED_FIELD`). `name` defaults to `"Web collaborator"` and
`color` to `"#0066ff"`. Rows expire after `ttlMs` (default 30 seconds) and are
pruned on list; the generated store heartbeats every `heartbeatMs` (default 15
seconds). Options: `className`, `singletonName`, `ttlMs`, `heartbeatMs`,
`migrationFile`.

## Staging

`staging: {}` adds a durable pull/ack/sunset queue and three API methods:

```ts
stagingPage({ limit, offset })
ackStaged({ ids })      // no ids (or {}) marks all pending entries pulled
sunsetStaged({ before }) // deletes pulled entries with pulledAt <= before
```

Staging records are upserted by id. An unchanged payload keeps its original
`updated_at` and `pulled_at`; a changed payload becomes pending again. Options:
`className`, `singletonName`, `kinds`, `migrationFile`.

Policy code writes staging through `context.staging()`:

```ts
await context.staging().upsert({
  id: `note:${note.id}`,
  kind: "note",
  noteId: note.id,
  payload: note,
  now: context.now(),
});

await context.staging().stageDeleted(id, tombstone, { prefix: "note" });
await context.staging().remove(`delete:${id}`);
```

The staging object also exposes `counts()`, `page()`, `markPulled(ids, now)`,
`markAllPulled(now)` and `sunset(before)`.

## Client, store and UI scaffolds

The generator writes:

- `src/app-api.generated.ts` — the Cap'n Web root; `src/api.ts` is the
  created-once facade where projects add getters or overrides;
- `src/app-client.generated.ts` — typed calls with retry and idempotency metadata;
  `src/client.app.ts` is the created-once subclass;
- `src/app-router.generated.ts` — dotted-path router for Cap'n Web sessions;
- `src/store.generated.ts` — optional cache-only offline store plumbing when
  `app.store` is declared. `store.file` is created once; it handles cache keys,
  paging, presence, staging and toast events;
- `src/policy/*.ts` — created-once policy stubs for custom operations, read
  transforms and entity methods;
- `ui.elements` — created-once custom element files and, unless `template: false`,
  a companion `.html` template. Set `template: false` when the project already
  owns its element and markup so the generator leaves both alone.

Use `app.store` to configure generated store plumbing:

```ts
store: {
  file: "src/store.js",
  generatedFile: "src/store.generated.ts",
  cacheOnlyOffline: true,
  cacheKey: "notes:snapshot:v1",
  workspaceKey: "notes:workspace",
  presence: true,
  staging: true,
}
```

## Generated vs. owned files

- **Generated (rewritten):** files with an `@generated` banner and schema
  fingerprint, including `*.generated.ts`, `src/do/*.ts`,
  `src/db/migrations/*.sql`, `src/services/*`, `src/worker.ts`.
- **Created once (never overwritten):** `src/api.ts`, `src/client.app.ts`,
  `src/services/registry.ts`, `src/db/normalisers.ts`, `src/policy/*.ts`,
  `src/services/database.ts`, `scripts/serve-db.ts` where applicable, and UI
  element/template files.
- **Handwritten:** schema source migrations, domain logic inside policy modules,
  UI elements/templates, and the app-specific `client.js`/`store.js` that map
  generated rows onto the UI contract.

Run `kerpa generate` after changing schema or config. Use
`kerpa generate --check` in CI: it fails when a generated file is missing or
stale and reports created-once files as skipped. `kerpa generate --dry-run`
shows the same statuses without writing.

## Example apps

- `desktopApps/noteman` in the wabebe workspace declares a `local-sqlite` app:
  one `notes` entity, one read and generated CRUD operations backed by a local
  SQLite process started beside Vite.
- `webApps/noteboy` declares a `durable-object` app with a `Note` entity,
  `Notebook` collection, snapshot/page reads, presence, staging and a
  created-once policy module that preserves Noteboy's domain rules for notes and
  feed items.
