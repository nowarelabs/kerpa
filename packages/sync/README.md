# `@kerpa/sync`

Domain-neutral outbox, cursor, ack window, archival, rescue sweep, and
alarm-driven sync cell.

It owns the delivery protocol (`read -> send -> ack`), bounded-page archival
and retention pruning, exponential backoff with jitter, and rescue sweeps, while
leaving domain nouns, SQL tables, and network clients to your application.

## 1. Append outbox events atomically

Build an outbox record or parameterized SQL statement alongside your domain write
in the same `db.batch()`:

```ts
import { OutboxAppender } from "@kerpa/sync";

const stmt = OutboxAppender.toStatement(
  `INSERT INTO outbound_events (id, scope, entity_type, entity_id, op, payload, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?)`,
  {
    scope: "tenant_1",
    entityType: "order",
    entityId: "ord_123",
    op: "insert",
    data: { total: 420 },
  },
);
```

## 2. Run the alarm-driven `SyncCell`

Implement `OutboxStore` (or use `MemoryOutboxStore` in tests) and `SyncTransport`,
then wire `SyncCell` into a Durable Object or cell host:

```ts
import { SyncCell, SyncFeed } from "@kerpa/sync";

const feed = new SyncFeed(outboxStore);
const cell = new SyncCell({ id: { name: "tenant_1" } }, storage, feed, transport);

await cell.arm();
await cell.alarm(); // reads page, sends via transport, validates AckWindow, advances cursor
```

- `AckWindow.validate()` ensures the peer acknowledges a sequence inside
  `(fromSeq, lastSeq]`; out-of-range or zero-progress acks trigger backoff.
- `BackoffPolicy` backs off exponentially with jitter and stops the alarm on
  terminal auth failures (`UNAUTHORIZED_ERROR`, `FORBIDDEN_ERROR`).

## 3. Archive, prune, and rescue

```ts
import { OutboxArchiver, RescueSweep } from "@kerpa/sync";

// Copy acknowledged events to object storage and prune payloads past retention
const archiver = new OutboxArchiver(outboxStore);
await archiver.sweep(archiveSink);

// Find scopes with pending backlog and non-terminal errors, then arm their cells
const rescue = new RescueSweep(outboxStore);
const { value } = await rescue.sweep();
```
