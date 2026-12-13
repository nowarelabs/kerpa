# Atlas — design and internals

Atlas is the reference full-stack Kerpa application: a local-first C4 blueprint
studio where a human and an agent edit the same graph through one audited write
path. This document covers the data model, the capability, the transport, the
browser read model and the decisions behind them.

For setup and the file map, read [README.md](./README.md).

## 1. The shape

```text
browser (workerd shell, one origin :3010)
┌───────────────────────────────────────────────────────────────┐
│ <atlas-app>                                                   │
│   home ── preview graph (Konva, read-only)                    │
│   studio ── rail · canvas (Konva) · inspector/activity/agent   │
│      │                                                        │
│      ├─ AtlasStore (ScopedDataset, localStorage cache)         │
│      └─ rpc.ts ── ConfigSource → RoutedSession → RpcClient      │
└───────────────────────────┬───────────────────────────────────┘
                            │ ws://localhost:3010/api  (Cap'n Web)
┌───────────────────────────▼───────────────────────────────────┐
│ src/index.ts — Worker entry                                    │
│   Api (generated)                                              │
│     blueprints.nodes.edges.changeSets.intents.events            │
│     blueprintApply.apply ──► applyChangeSet(db, input)          │
└───────────────────────────┬───────────────────────────────────┘
                            │ fetch over the ATLAS_DB binding
┌───────────────────────────▼───────────────────────────────────┐
│ scripts/serve-db.ts — 127.0.0.1:3021                           │
│   node:sqlite · openDatabase() · migrations                     │
│   .atlas/db.sqlite3                                             │
└────────────────────────────────────────────────────────────────┘
```

There is no separate frontend server, no proxy, and no build-time backend URL.
The shell serves `/`, `/app.css`, `/client.js`, `/config.json`, `/healthz`, and
hands everything else (only `/api` today) to `src/index.ts`.

## 2. Data model

All tables are `STRICT`; timestamps are epoch milliseconds.

| Table         | Purpose                                              | Writes                      |
| ------------- | ---------------------------------------------------- | --------------------------- |
| `blueprints`  | One repository model (id, name, root path, revision) | generated CRUD              |
| `nodes`       | The C4 tree and canvas geometry                      | generated CRUD + capability |
| `edges`       | Directed relations between nodes                     | generated CRUD + capability |
| `change_sets` | One titled, authored write                           | blocked; capability only    |
| `intents`     | One action inside a change set, with its payload     | blocked; capability only    |
| `events`      | Activity stream for the blueprint                    | blocked; capability only    |

`nodes` carries both the tree and the drawing: `parent_id` is the C4 drill-down,
`level` is `system | container | component | code`, and `x, y, width, height,
sort` are world coordinates on one shared canvas. `edges` references two nodes
with `ON DELETE CASCADE`, so tombstoning a node removes its edges in the same
transaction. `LocalSqliteClient` enables `PRAGMA foreign_keys = ON`.

Generic writes on the audit tables are blocked in `kerpa.config.ts`:

```ts
blockedWrites: {
  change_sets: ["create", "update", "upsert", "delete"],
  intents:     ["create", "update", "upsert", "delete"],
  events:      ["create", "update", "upsert", "delete"],
}
```

The generated transport therefore exposes reads and queries for them, but the
only way to append is `blueprintApply.apply`.

## 3. The capability

`src/use_cases/apply_change_set.ts` is the domain. `kerpa generate` wires it to
the API as `blueprintApply.apply` using the `generate.capabilities` block:

```ts
{
  name: "BlueprintApply",
  getter: "blueprintApply",
  module: "src/use_cases/apply_change_set.ts",
  methods: [{ method: "apply", operation: "applyChangeSet", args: ["input"], resultType: … }],
}
```

### Input

`ApplyChangeSetInput` = `blueprintId`, optional `title`, `summary`, `author`,
`authorKind`, and a non-empty `intents` array. Each intent is:

| Field     | Applies to              | Meaning                                   |
| --------- | ----------------------- | ----------------------------------------- |
| `action`  | all                     | `create`, `modify`, `verify`, `tombstone` |
| `nodeId`  | modify/verify/tombstone | the node the action names                 |
| `payload` | create/modify           | new fields, or the patch                  |
| `edge`    | create                  | optional outgoing edge from the new node  |

`payload` keys are camelCase (`parentId`) and mapped to columns (`parent_id`).

### Validation

The function parses the envelope first, then validates every intent **before**
building the batch:

- blueprint must exist;
- create needs a non-empty name, a valid level and status, and an existing
  parent when `parentId` is given;
- create edge needs a different target and a valid kind;
- modify needs at least one known field, and each field is type-checked
  (`level`, `status`, `name`, numbers, `parentId`, strings);
- modify/verify/tombstone need a node that belongs to the blueprint.

### Commit

One `db.batch()` contains, in order:

1. the `change_sets` row (`status = 'applied'`);
2. the node/edge statements for every intent;
3. one `intents` row per action, carrying the original payload JSON and its
   position;
4. one `events` row: `"<title> · N intents"`.

A failure anywhere fails the whole batch, so the graph, the audit trail and the
activity feed can never disagree. The result returns `changeSetId`, `applied`,
`nodeIds` and `createdAt`, which the UI uses to flash new cards.

Authorship is explicit: `author_kind` is `human` or `agent`, and `author`
defaults to `you` or `agent`. The activity panel renders both with the same card.

## 4. Transport

### Server

`src/services/database.ts` is the driver choice: it passes the `ATLAS_DB`
service binding into `@kerpa/backend`'s HTTP driver with `Guard.standard` and
`ProblemFactory.standard`. `src/index.ts` answers `/api` only:

```ts
return await newWorkersRpcResponse(request, new Api(db, null));
```

`newWorkersRpcResponse` upgrades WebSocket requests (Cap'n Web) and also answers
plain HTTP for one-shot calls. The database handle is closed for non-WebSocket
requests.

`Api` extends the generated `GeneratedApi`, which owns one RPC adapter per table
plus the `blueprintApply` capability. The app adds nothing; the file exists so a
future route has a home.

### Browser

`src/app/rpc.ts` composes the three pieces `@kerpa/client` provides:

```ts
new ConfigSessionFactory(
  new ConfigSource(),
  (url) => new RoutedSession(newWebSocketRpcSession(url), createPathRouter()),
  `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api`,
);
```

`ConfigSource` fetches `/config.json` (the generated shell serves `{}`), and the
fallback keeps the same-origin socket when the file is missing. `RpcClient`
handles the lazy session, envelope decoding, timeouts and reconnect. The typed
`Client` extends the generated one with the single capability method.

Paths are generated, not typed by hand. Table paths use the same getter name as
the API (`changeSets.query`, not `change_sets.query`), so a snake_case table
still addresses the camelCase getter on the Cap'n Web root.

### SQLite process

`scripts/serve-db.ts` is a 100-line `node:http` server implementing the exact
wire format `HttpSqlClient` speaks:

| Route         | Body                    | Result                   |
| ------------- | ----------------------- | ------------------------ |
| `GET /ping`   | –                       | `{ ok: true }`           |
| `POST /query` | `{ sql, args }`         | `{ columns, rows, … }`   |
| `POST /batch` | `{ statements: [...] }` | one result per statement |
| `POST /exec`  | `{ sql }`               | `{ rowsAffected }`       |

`openDatabase({ file, migrations })` applies migrations exactly once (tracked in
the database), so the seed is not re-inserted on restart. `kerpa dev` starts this
process through `dev.services` and waits on `healthUrl` before launching workerd.

## 5. Browser read model

`AtlasStore extends ScopedDataset<AtlasDocument>`:

- **empty**: the last document from `localStorage` (`atlas.document.v1`), or an
  empty blueprint;
- **load**: one `Promise.all` of blueprint + nodes + edges + recent change sets
  - recent events;
- **apply**: replaces the document and persists it;
- **refresh**: force-hydrates, and marks `online: false` instead of clearing the
  graph when the backend is unreachable.

The domain methods (`moveNode`, `editNode`, `createNode`, `removeNode`,
`verifyNode`, `runAgent`) all build a change-set envelope and call `write()`:

```text
write(input)
  ├─ project(document, input)         optimistic document (pending rows)
  ├─ apply(optimistic)                paint immediately
  ├─ client.applyChangeSet(input)     one capability call
  ├─ refresh()                        replace with the SQLite truth
  └─ catch → apply(before) + toast    roll back on refusal
```

`project()` mirrors the capability for creates, modifies, verifies and
tombstones, including the edge given on a create. It is deliberately simple: it
exists to make a drag or an agent write feel instant, not to be a second source
of truth. The backend snapshot always wins.

## 6. Canvas

`src/app/ui/canvas.ts` wraps one Konva `Stage` with two layers: edges (not
listening) and cards (draggable). The class owns:

- **fit** — computes the bounding box of the visible cards and animates the
  stage to it (clamped 0.32–1.2);
- **zoom** — wheel zoom around the pointer, clamped 0.22–2.4;
- **edges** — quadratic curves between card borders with an arrowhead and an
  optional mono label; dashed for `async`;
- **cards** — level label, status dot, name, technology, selected ring, dashed
  outline for `changing`, and a search dim;
- **gestures** — click selects, double-click drills, drag-end reports `x, y`;
- **flash** — an expanding ring after an agent write.

The canvas never writes. It reports `onSelect`, `onDrill` and `onMove`; the
element turns a move into `store.moveNode()`. On the home page the same class is
constructed with `readOnly: true`, so it pans nowhere and its cards never move.

## 7. Studio behaviour

- **Levels** (`1`–`4`): filter top-level nodes by `level` when there is no
  focus. Drilling sets `focusId` and shows `childrenOf(focus)` instead.
- **Crumbs**: `pathTo(focusId)` walks `parent_id`; every crumb re-focuses.
- **Rail**: systems → containers → components → code, with status dots and
  child counts. A search replaces the tree with flat matches.
- **Inspector**: name, status, technology and description; commit, verify and
  tombstone each produce one change set, and `Open containers` / `Open
  components` / `Open code` drills into the selected node. Metadata shows id,
  updated time and position.
- **Activity**: change-set cards (author chip, title, summary, status, time) and
  the event stream.
- **Agent**: a JSON editor and three actions — apply the pasted set, run a
  scripted "propose then verify" simulation, or reset the example. The example
  targets the current system.

`Add a node` opens a native `<dialog>`; the submitted create intent is `planned`
until verified. `Escape` returns home; `F` refits the canvas.

## 8. Generation boundary

Generated (never edit): `src/db/*.generated.ts`, `src/db/schema.json`,
`src/services/**`, `src/rpcs/**`, `src/api.generated.ts`,
`src/client.generated.ts`, `src/client/router.generated.ts`, `src/types/**`,
`src/server/index.generated.ts`, `workerd.capnp`.

Hand-written: the two migrations, `src/services/database.ts`, `src/index.ts`,
`src/api.ts`, `src/client.ts`, `src/use_cases/apply_change_set.ts`,
`src/app/**`, `scripts/serve-db.ts`, `kerpa.config.ts`.

`kerpa generate` runs every emitted `.ts`/`.json` file through the same oxfmt
that `kerpa fmt` uses, so regenerating is byte-stable and `kerpa generate
--check` is a reliable gate. This is the invariant the framework promises in the
root README ("generators emit already-formatted output").

## 9. Failure modes

| Symptom                      | Meaning                                                           |
| ---------------------------- | ----------------------------------------------------------------- |
| `Offline · cached`           | `/api` unreachable; last document is shown and writes are blocked |
| `RESOURCE_NOT_FOUND`         | blueprint, node or parent id does not exist                       |
| `VALIDATION_ERROR`           | an intent is malformed (empty name, bad level, no fields)         |
| `SQL_ERROR`                  | the SQLite process refused the batch; nothing was committed       |
| Canvas empty after switching | that level has no nodes under the current focus                   |

The UI toasts the returned problem and restores the pre-write document, so a
refused change set never leaves a half-painted graph.

## 10. Extending it

- **A second blueprint**: `AtlasStore` already takes a `blueprintId`; make the
  studio switch it and the cache key follows the scope.
- **A new intent**: add the action to the SQL check, `parse()`, `edit()` and
  `project()`. Regenerate and the client/type surface follows.
- **Live collaboration**: the capability already emits `events`; a cell that
  tails the `events` table can broadcast change-set ids to other sessions.
- **Cloud target**: replace `scripts/serve-db.ts` with a D1 binding and
  `D1SqlClient`; nothing above `databaseFor` changes.
