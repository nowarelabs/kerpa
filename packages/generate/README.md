# `@kerpa/generate`

Deterministic emitters for the files a Kerpa backend would otherwise
hand-maintain: the canonical schema module, table metadata and row types, seven
CRUD services per table, transport-neutral RPC adapters, the registry, the API
facade, the typed client and the relation graph.

Every behaviour is a class, one per file. Emitters are pure: they read a
resolved config and a `TableShape` and return `GeneratedFile[]`. Nothing reads
the filesystem, so the same schema produces the same bytes in a test and in a
project.

## CLI workflow

Most applications use the generator through `@kerpa/cli`. Declare the schema
source in `kerpa.config.ts`:

```ts
import { defineConfig } from "@kerpa/cli";

export default defineConfig({
  schema: {
    json: "src/db/schema.json",
    sql: ["src/db/migrations"],
  },
  generate: {
    blockedWrites: { outbound_events: ["create", "update", "delete"] },
  },
});
```

Then generate and verify the committed files:

```bash
kerpa db schema
kerpa generate
kerpa generate table products
kerpa generate usecase checkout
kerpa generate cell cleanup
kerpa generate --check
kerpa generate --dry-run
```

`kerpa db schema` writes the canonical schema from SQL or SQLite.
`kerpa generate` writes the full project; the `table`, `usecase`, and `cell`
subcommands scaffold one capability. Use `--check` in CI and `--dry-run` to
preview changes without writing.

## Build

```ts
import { ProjectBuilder } from "@kerpa/generate";

const files = ProjectBuilder.build({
  schema,
  blockedWrites: { outbound_events: ["create", "update", "delete"] },
});
```

`ProjectBuilder.table(config, name)` emits one table's vertical without touching
the registry, the API facade or the client. `ProjectBuilder.useCase` and
`ProjectBuilder.cell` scaffold the two non-table capabilities.

A table with a single-column primary key gets full CRUD; a composite key gets
query and find-by only; a table without a primary key gets metadata only.

## Typed SQL queries

Pass the queries discovered from `.sql` files as `queries`:

```ts
ProjectBuilder.build({
  schema,
  queries: [
    {
      file: "src/db/queries/revenue.sql",
      typeName: "Revenue",
      cardinality: "many",
      params: ["store_id"],
    },
  ],
});
```

The generator emits three files (plus one created-once policy per query):

- `src/use_cases/queries.generated.ts` — `GeneratedQueries extends UseCase`,
  one transport-neutral method per query;
- `src/rpcs/queries.generated.ts` — `QueriesRpc extends RpcTarget`, delegating
  the readable methods to `GeneratedQueries`. Mutations and `exec` statements
  stay off the transport so a client cannot bypass a use case's policy;
- `src/use_cases/queries/<query>.ts` — a created-once `Validator` and `Mapper`
  pair per query. The use case validates the caller's input, maps it onto the
  statement's parameter names, then runs the query.

The policy input defaults to the query's SQL parameter type, so a query works
as soon as it is generated. Fill the validator and mapper in when the wire
shape differs from the SQL shape (for example, a camelCase UI contract onto
snake_case columns). Rerunning the generator never overwrites a policy file.

`GeneratedApi` exposes the RPC adapter as `get queries()`, so a typed query is
callable over Cap'n Web without a hand-written use case or adapter. Use
`ProjectBuilder.queryUseCases` when a project only wants the query capability
without the rest of the project.

## Typed client

`ProjectBuilder.build` also emits `src/client.generated.ts` and a create-once
`src/client.ts`. One client class exists per queryable table, and every method
calls `"<table>.<operation>"` through one invoker:

```ts
import { RpcClient } from "@kerpa/rpc";
import { Client } from "./client.ts";

const client = new Client(new RpcClient({ sessions }));
const page = await client.products.query({ limit: 20 });
const saved = await client.products.create({ name: "Tea", price: 120 }, { signal });
```

The invoker interface is emitted, not imported, so the client has no runtime
dependency on `@kerpa/rpc`, Cap'n Web or HTTP. `RpcClient` satisfies it
structurally. Envelope decoding belongs to the invoker: a method returns the
row, page or delete result, and a refused envelope has already become a
`BackendError`.

Every method accepts `signal`, `timeoutMs`, `retry` and `idempotencyKey` as
per-call options, so a queued write can carry its stable key without changing
the row type.

`clientPrefix` changes the default path prefix (`"api"` makes it
`"api.products.create"`), and a caller can override it per client with
`new Client(invoker, { prefix: "v2" })`. The `delete` operation is exposed as
the `delete` method, which is a valid class member name.

## Write

```ts
import { GeneratedWriter } from "@kerpa/generate";

const result = await new GeneratedWriter(root, { check: true }).apply(files);
```

`check` never writes and reports `missing` or `stale`. `dryRun` resolves the same
statuses without touching disk. The default writes only files whose bytes
differ.

Some files are `mode: "create"`: `normalisers.ts`, the registry entry point, the
API entry point and the client entry point belong to the application after the
first run, so they are created once and then reported as `skipped`.

## Declarative apps

The `generate.app` block turns a schema into an application surface for either
the Durable Object runtime or a local SQLite database:

```ts
export default defineConfig({
  generate: {
    runtime: "durable-object",
    app: {
      entities: [{ table: "notes", className: "Note", revisionColumn: "revision" }],
      collections: [{ name: "notes", entity: "notes", seed: ["note-welcome"] }],
      reads: [
        {
          name: "snapshot",
          collection: "notes",
          entity: "notes",
          includePresence: true,
          includeStaging: true,
          rowsKey: "notes",
          path: "app.snapshot",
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
      ],
      presence: {},
      staging: {},
      ui: { elements: [{ tag: "note-card", title: "Note Card" }] },
    },
  },
});
```

`runtime: "durable-object"` emits entity, collection, presence and staging
Durable Objects, idempotent migrations, the Cap'n Web root, app client, dotted
path router, store plumbing and Worker entry. `runtime: "local-sqlite"` emits
the same API/client/policy surface over one local database, plus the loopback
HTTP database driver and server script.

Writes become generated CRUD or delegate to a created-once policy module via
`policyModule`/`policyExport` or `kind: "custom"`. The policy receives an
`AppPolicyContext` with `entity`, `collection`, `presence`, `staging`, `key`,
`now` and `clientId` helpers, so the generated root owns transport, workspace
scoping and `Result` envelopes while the policy owns domain rules. Reads can
also set `transform: true` to call `transform<Name>` in `src/policy/app.ts`.

Created-once files are never overwritten. That includes `src/api.ts`,
`src/client.app.ts`, `src/policy/*.ts`, store wrappers and UI elements. UI
descriptors with `template: false` leave both the element and its markup to the
project. Generated SQL migrations use `--` banners and `IF NOT EXISTS` so the
same statements are valid SQLite and safe to run on every wake-up.

`kerpa generate --check` verifies both rewritten and created-once output. See
[`docs/declarative-app-dsl.md`](../../docs/declarative-app-dsl.md) for the full
reference, including presence, staging, policy context and runtime differences.

## Policy

The schema fixes names and shapes. The application fixes policy:

- `normaliserTags` and `normaliser(table, column)` choose the tags
  `normalisers.ts` registers;
- `defaults(table, column)` chooses the columns the planner fills in;
- `blockedWrites` names operations only a use case may perform;
- `types` overrides a column's TypeScript type;
- `include` and `exclude` narrow what is generated;
- `clientPrefix` mounts the generated client under a dotted path prefix;
- `layout` moves any generated path.

Inference is deliberately conservative: a text `id` primary key becomes a ULID,
`created_at`/`updated_at` become `now`, and a column with a SQL default is left
to the database. Every generated file states the schema fingerprint in its
header.
