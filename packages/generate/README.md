# `@kerpa/generate`

Deterministic emitters for the files a Kerpa backend would otherwise
hand-maintain: the canonical schema module, table metadata and row types, seven
CRUD services per table, transport-neutral RPC adapters, the registry, the API
facade and the relation graph.

Every behaviour is a class, one per file. Emitters are pure: they read a
resolved config and a `TableShape` and return `GeneratedFile[]`. Nothing reads
the filesystem, so the same schema produces the same bytes in a test and in a
project.

## Build

```ts
import { ProjectBuilder } from "@kerpa/generate";

const files = ProjectBuilder.build({
  schema,
  blockedWrites: { outbound_events: ["create", "update", "delete"] },
});
```

`ProjectBuilder.table(config, name)` emits one table's vertical without touching
the registry or the API. `ProjectBuilder.useCase` and `ProjectBuilder.cell`
scaffold the two non-table capabilities.

A table with a single-column primary key gets full CRUD; a composite key gets
query and find-by only; a table without a primary key gets metadata only.

## Write

```ts
import { GeneratedWriter } from "@kerpa/generate";

const result = await new GeneratedWriter(root, { check: true }).apply(files);
```

`check` never writes and reports `missing` or `stale`. `dryRun` resolves the same
statuses without touching disk. The default writes only files whose bytes
differ.

Some files are `mode: "create"`: `normalisers.ts`, the registry entry point and
the API entry point belong to the application after the first run, so they are
created once and then reported as `skipped`.

## Policy

The schema fixes names and shapes. The application fixes policy:

- `normaliserTags` and `normaliser(table, column)` choose the tags
  `normalisers.ts` registers;
- `defaults(table, column)` chooses the columns the planner fills in;
- `blockedWrites` names operations only a use case may perform;
- `types` overrides a column's TypeScript type;
- `include` and `exclude` narrow what is generated;
- `layout` moves any generated path.

Inference is deliberately conservative: a text `id` primary key becomes a ULID,
`created_at`/`updated_at` become `now`, and a column with a SQL default is left
to the database. Every generated file states the schema fingerprint in its
header.
