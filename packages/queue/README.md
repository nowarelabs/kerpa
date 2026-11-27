# `@kerpa/queue`

A durable, serializable mutation queue between an optimistic store and the
network. Enqueue an intent once, flush it in order, and keep the same
idempotency key across retries, reloads and reconnects.

A queued mutation and a stored queue are plain JSON, because both outlive the
process that created them. Every transition is owned by `MutationQueue`.

## Define handlers

A handler is the only part of the queue that knows the network:

```ts
import { MutationHandler, type MutationContext } from "@kerpa/queue";
import type { Client } from "./client.ts";

interface NewProduct {
  name: string;
  price: number;
}

class CreateProduct extends MutationHandler<NewProduct> {
  constructor(private readonly client: Client) {
    super();
  }

  execute(payload: NewProduct, context: MutationContext): Promise<unknown> {
    return this.client.products.create(payload, {
      signal: context.signal,
      retry: false,
      idempotencyKey: context.idempotencyKey,
    });
  }
}
```

The context carries `signal`, `attempt` and `idempotencyKey`. Forward the key to
your backend through the generated client's `idempotencyKey` option, or through
the session metadata, so a redelivered mutation is a server-side no-op.

## Create the queue

```ts
import {
  LocalStorageQueueStorage,
  MutationHandlers,
  MutationQueue,
  OnlineGate,
} from "@kerpa/queue";

const handlers = new MutationHandlers().register("products.create", new CreateProduct(client));

const queue = new MutationQueue({
  handlers,
  storage: new LocalStorageQueueStorage("my-app.queue"),
  online: new OnlineGate(),
});

await queue.load();
queue.start();
```

`load()` restores the persisted queue. An item persisted as `inflight` becomes
`pending`, because no handler from the previous process can still be running.

## Enqueue and flush

```ts
await queue.enqueue("products.create", { name: "Tea", price: 120 });

await queue.flush(); // manual drain
queue.pending(); // inspect
queue.deadLetters(); // exhausted mutations
await queue.retry(id); // dead -> pending with a fresh budget
await queue.remove(id);
await queue.clear();
```

Enqueueing the same `name` plus the same canonical payload returns the existing
mutation instead of adding a second one. `Fingerprint` sorts object keys, so
property order cannot change the key. Pass `options.idempotencyKey` when the
same intent must be recognised across differently shaped payloads.

## Ordering and retry

One mutation is flushed at a time, in enqueue order. A failure backs off the
head and leaves the rest untouched, which preserves causality between writes to
the same row. Success removes the head; a mutation that exhausts
`maxAttempts` becomes a dead letter instead of being dropped.

```ts
import { BackoffPolicy } from "@kerpa/queue";

const queue = new MutationQueue({
  handlers,
  backoff: new BackoffPolicy({
    baseDelay: 1_000,
    factor: 2,
    maxDelay: 30_000,
    jitter: 0.2,
  }),
  maxAttempts: 5,
});
```

Retry timing lives in `BackoffPolicy`, not in the queue. Tests set `jitter: 0`
and a pinned `QueueClock` to assert exact delays.

## Offline gating

`OnlineGate` adds manual override and one shared subscription over an
`OnlineSource`. The default `BrowserOnlineSource` watches `online` / `offline`;
in a non-browser host it reports online, so a Node-side flush still runs.

`start()` flushes now, flushes again on reconnect, and schedules the next retry
from `nextAttemptAt`. `stop()` aborts an in-flight handler and cancels timers;
pending mutations survive.

## Persistence

```ts
import { LocalStorageQueueStorage, MemoryQueueStorage } from "@kerpa/queue";
```

Both implement `QueueStorage`. `QueueSnapshotCodec` validates a stored snapshot
before any mutation is accepted, and an incompatible version fails loudly
instead of replaying unknown work.

## Classes

| Class                                | Responsibility                                          |
| :----------------------------------- | :------------------------------------------------------ |
| `MutationQueue`                      | State machine, ordering, persistence and notifications. |
| `MutationHandler`                    | Base class for one network operation.                   |
| `MutationHandlers`                   | Named handler registry.                                 |
| `Idempotency` / `Fingerprint`        | Stable keys from canonical JSON.                        |
| `BackoffPolicy`                      | Bounded exponential backoff with jitter.                |
| `QueueClock`                         | Time and timer seam.                                    |
| `OnlineGate` / `BrowserOnlineSource` | Connectivity signal and override.                       |
| `QueueSnapshotCodec`                 | Snapshot validation and JSON codec.                     |
| `QueueStorage`                       | `MemoryQueueStorage`, `LocalStorageQueueStorage`.       |

## Runtime

The package imports no `@kerpa/*` runtime and never `node:*`. It is safe in a
browser, a service worker and a test process.
