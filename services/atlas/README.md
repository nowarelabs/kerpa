# Atlas

Atlas is a local-first C4 blueprint studio: an editable map of a repository's
systems, containers, components and code. A human drags a card, an inspector
edits a row, and an agent submits JSON — all three become the same **change
set**, committed atomically to SQLite.

It is also the reference application for the full Kerpa stack: one workerd
worker serves the shell and the Cap'n Web API, a local `node:sqlite` process owns
the file, and everything between the schema and the typed client is generated.

## Quick start

```bash
cd services/atlas
nix develop ../.. --command bash -lc './node_modules/.bin/kerpa dev'
```

- Studio: <http://localhost:3010>
- API: `ws://localhost:3010/api`
- SQLite: `.atlas/db.sqlite3` (created on first run)
- Database process: `127.0.0.1:3021` (started by `kerpa dev`)

The first open seeds a C4 model of the Kerpa repository itself — 35 nodes across
four levels, 12 edges, two change sets and three events.

## Scripts

| Command            | What it does                                  |
| ------------------ | --------------------------------------------- |
| `kerpa dev`        | Build, start SQLite, serve workerd on `:3010` |
| `kerpa build`      | Client, shell worker, `workerd.capnp`         |
| `kerpa db migrate` | Apply `src/db/migrations`                     |
| `kerpa db schema`  | Write `src/db/schema.json`                    |
| `kerpa generate`   | Regenerate the 66 derived files               |
| `kerpa typecheck`  | `tsconfig.json` and `tsconfig.app.json`       |
| `kerpa check`      | Format, lint and project invariants           |

All of them run through the workspace devshell:

```bash
nix develop ../.. --command bash -lc './node_modules/.bin/kerpa check'
```

## What is generated

The schema is the only source of truth for data shape. `kerpa generate` writes:

```text
src/db/schema.generated.ts        table metadata
src/db/relations.generated.ts     foreign-key graph
src/db/schema.json                canonical schema
src/services/<table>/             create/read/update/delete/upsert/query/findBy
src/rpcs/<table>.ts               transport adapters
src/api.generated.ts              one getter per table + blueprintApply
src/client.generated.ts           typed browser client
src/client/router.generated.ts    dotted paths for the client router
src/types/                        ambient declarations
src/server/index.generated.ts     asset shell
workerd.capnp                     module map and bindings
```

Hand-written files: `src/index.html`, `src/app/**`, `src/index.ts` (Worker
entry), `src/services/database.ts` (driver choice), `src/use_cases/*.ts` (domain),
`src/db/migrations/*.sql` (schema and seed), `scripts/serve-db.ts` (local SQLite
transport) and `kerpa.config.ts`.

## One write path

Reading is ordinary generated CRUD. Writing the graph is not: `change_sets`,
`intents` and `events` have generic writes **blocked** in `kerpa.config.ts`, so
the only way to change the graph is the `blueprintApply.apply` capability.

```jsonc
{
  "blueprintId": "bp-kerpa",
  "title": "scout · add a realtime gateway",
  "summary": "One container, one edge.",
  "authorKind": "agent", // or "human"
  "author": "scout",
  "intents": [
    {
      "action": "create",
      "payload": {
        "name": "Realtime Gateway",
        "level": "container",
        "parentId": "sys-services",
        "kind": "gateway",
        "technology": "Durable Objects",
        "status": "planned",
        "x": 900,
        "y": 420,
      },
      "edge": { "targetId": "ctr-client", "label": "pushes", "kind": "async" },
    },
  ],
}
```

Intent actions are `create`, `modify`, `verify` and `tombstone`. The capability
validates the whole set first, then commits nodes, edges, the change-set row, its
intents and the event in one SQLite transaction. A rejected intent leaves no
partial graph.

The browser never bypasses this: drags, inspector edits, verify/tombstone
buttons and the agent console all call `store.write()`, which posts a change set
and then re-reads the document. An optimistic document paints immediately and is
rolled back if the capability refuses it.

## Local-first

`AtlasStore` extends `@kerpa/dataset`, so the last document is cached in
`localStorage` and rendered before the socket opens. The socket URL is derived
from `location` (`ws(s)://<host>/api`), with `/config.json` and a same-origin
fallback behind it. When the backend is unreachable the studio says
`Offline · cached` and keeps the last graph.

The SQLite process is a real separate process because workerd cannot open a
database file. `scripts/serve-db.ts` speaks the three verbs `@kerpa/backend`'s
HTTP driver already uses (`/ping`, `/query`, `/batch`, `/exec`) and reuses
`openDatabase()` for migrations.

## Layout

```text
src/
  app/
    client.ts        registers <atlas-app>
    rpc.ts           config discovery + routed Cap'n Web session
    store.ts         ScopedDataset read model and change-set writes
    types.ts         row re-exports and C4 vocabulary
    styles.css       the whole stylesheet (served as /app.css)
    ui/
      atlas.ts       home, studio, inspector, activity, agent console
      canvas.ts      Konva pan/zoom/drag projection
      dom.ts         DOM builder, no innerHTML
      icons.ts       inline SVG
  db/migrations/     schema + seeded Kerpa blueprint
  use_cases/
    apply_change_set.ts   the capability and its validation
  services/          generated table verticals
  rpcs/              generated transport adapters
  index.ts           Worker entry (/api only)
scripts/
  serve-db.ts        local SQLite HTTP process
```

## Design notes

- **SpaceFS editorial language**: `#fbfbfb` paper, near-black ink, one accent
  blue (`#0066ff`), 2px blue buttons, 6px radii, mono labels, large weight-400
  headlines with tight tracking.
- **Konva** (MIT) owns hit-testing and the scene graph. Cards are 220×104, the
  stage pans and zooms, and single drags become `modify` intents.
- **Two surfaces, one read model**: an editorial home that explains the model
  and previews the graph, and the studio (outline rail, canvas, inspector /
  activity / agent panel).
- **No markup strings**: `h()` builds every element, so user text is always text
  and `no-inner-html` stays green.
