# `@kerpa/sync`

Domain-neutral outbox, cursor, acknowledgment, archival, rescue, and alarm-driven
sync primitives. The package owns the `read -> send -> ack` protocol while your
application supplies persistence, transport, and domain records.

## 1. Append outbox events atomically

Build an outbox record or parameterized statement in the same database batch as
the domain write:

```ts
import { OutboxAppender } from "@kerpa/sync";

const statement = OutboxAppender.toStatement(
  `INSERT INTO outbound_events
     (id, scope, entity_type, entity_id, op, payload, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?)`,
  {
    id: "evt_123",
    scope: "tenant_1",
    entityType: "order",
    entityId: "ord_456",
    op: "insert",
    data: { total: 420 },
    createdAt: Date.now(),
  },
);
```

Use `MemoryOutboxStore` in tests and local prototypes. `SqlOutboxStore` is the
production SQL implementation: it owns the outbox, cursor, and archive tables,
assigns per-scope sequence numbers, and exposes the DDL through `schema()`:

```ts
import { SqlOutboxStore } from "@kerpa/sync";

for (const statement of SqlOutboxStore.schema()) await db.exec(statement);
const store = new SqlOutboxStore(db, { scopeColumn: "store_id" });
```

`kerpa generate sync` writes this scaffold and the matching migration. A
project with a different storage layer still implements `OutboxStore` directly.

## 2. Deliver through a `SyncCell`

Choose one peer for the cell and use it for reads, sends, acknowledgments,
failures, and status. The transport returns the last sequence durably accepted
by that peer:

```ts
import { ProblemFactory, Results } from "@kerpa/backend";
import { MemoryOutboxStore, SyncCell, SyncFeed, type SyncTransport } from "@kerpa/sync";

const store = new MemoryOutboxStore();
const feed = new SyncFeed(store, "edge");

const transport: SyncTransport = {
  async send({ scope, peer, events }) {
    const response = await fetch(`https://sync.example.com/${scope}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ peer, events }),
    });

    if (!response.ok) {
      return Results.fail(
        ProblemFactory.standard.problem("SERVICE_UNAVAILABLE", `Sync returned ${response.status}.`),
      );
    }

    const body = (await response.json()) as { ackedSeq: number };
    return Results.ok({ ackedSeq: body.ackedSeq });
  },
};

const cell = new SyncCell(ctx, storage, feed, transport, { peer: "edge" });
await cell.arm();
```

`storage` is your host's `SyncCellStorage` implementation. A Durable Object host
should delegate its alarm to `await cell.alarm()`; Kerpa schedules the alarm, and
the cell decides whether to continue or back off. `cell.status()` and
`cell.readPage()` use the same configured peer unless a caller explicitly
overrides it.

For retention, `OutboxArchiver` writes acknowledged events to an `ArchiveSink`.
`MemoryArchiveSink` is in-memory; `FetchArchiveSink` PUTs to an R2/S3-compatible
HTTP endpoint (signing is a callback); `FileArchiveSink` writes below a directory
and is reachable from `@kerpa/sync/node`.

`AckWindow.validate()` rejects acknowledgments outside `(fromSeq, lastSeq]` or
with no progress. `SyncFeed` and `MemoryOutboxStore` also reject acknowledgments
beyond the current head so a bad peer cannot suppress future events.

## 3. Export and bind the host cell

Export the Durable Object class from the cell barrel and declare it in the
generated shell:

```ts
// src/cells/index.ts
export { TenantSyncCell } from "./tenant-sync.cell.js";
```

```ts
// kerpa.config.ts
import { defineConfig } from "@kerpa/cli";

export default defineConfig({
  shell: {
    cells: [{ className: "TenantSyncCell", bindingName: "TENANT_SYNC" }],
  },
});
```

`kerpa shell` adds the namespace and binding to `workerd.capnp`; the generated
worker re-exports the cell barrel. `kerpa verify` checks all three links.

## 4. Archive, prune, and rescue

```ts
import { OutboxArchiver, RescueSweep } from "@kerpa/sync";

const archiver = new OutboxArchiver(store);
await archiver.sweep(archiveSink);

const rescue = await new RescueSweep(store).sweep();
if (!rescue.ok) throw new Error(rescue.problem.detail);

for (const entry of rescue.value.entries) {
  await armCell(entry.scope, entry.peer);
}
```

Archival copies acknowledged events to object storage and prunes payloads after
the retention window. Rescue sweeps return only scopes with pending backlog and
non-terminal errors, so the caller can re-arm the corresponding cell.
