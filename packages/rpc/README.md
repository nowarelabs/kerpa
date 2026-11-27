# `@kerpa/rpc`

A network-backed transport around one lazy session. Envelopes decode into
values or `BackendError`; transport failures can retry, time out or cancel; and
a generated client adds typed methods over `RpcClient.call`.

The framework never imports a socket library. A project implements
`RpcSessionFactory` and `RpcSession`; the same client then serves Cap'n Web,
HTTP, a WebSocket or an in-process double.

## The boundary

A call returns a Kerpa envelope:

```ts
type RpcEnvelope<T> = { ok: true; value: T } | { ok: false; problem: ProblemDetails };
```

`EnvelopeDecoder` turns `ok: true` into the value, `ok: false` into
`BackendError`, and anything else into `RpcProtocolError`. A refused envelope is
never retried.

```ts
import { BackendError } from "@kerpa/rpc";

try {
  await client.call("products.read", { id });
} catch (error) {
  if (error instanceof BackendError) {
    error.code; // stable backend code
    error.status; // optional HTTP status
    error.problem; // the whole problem document
  }
}
```

## Session adapter

```ts
import type { RpcCallMeta, RpcSession, RpcSessionFactory } from "@kerpa/rpc";

class SocketSession implements RpcSession {
  closed = false;

  async invoke(
    path: string,
    args: readonly unknown[],
    signal: AbortSignal,
    meta?: RpcCallMeta,
  ): Promise<unknown> {
    const [table, operation] = path.split(".");
    return this.stub[table][operation](...args, {
      signal,
      idempotencyKey: meta?.idempotencyKey,
    });
  }

  close(): void {
    this.closed = true;
    this.socket.close();
  }
}

class SocketSessions implements RpcSessionFactory {
  async open(): Promise<RpcSession> {
    return new SocketSession(await this.connect());
  }
}
```

`invoke` receives a dotted path, the positional arguments, one abort signal and
optional call metadata. It resolves the raw envelope; the client decodes it. An
`idempotencyKey` arrives in the metadata when a queued write is replayed.

## Client

```ts
import { ReconnectPolicy, RpcClient } from "@kerpa/rpc";

const client = new RpcClient({
  sessions: new SocketSessions(),
  timeoutMs: 15_000,
  retry: new ReconnectPolicy({ attempts: 3, baseDelay: 250 }),
});

const product = await client.call<Product>("products.read", { id });

// Reads may retry; writes should not unless the backend is idempotent.
const page = await client.call<Page<Product>>("products.query", { limit: 20 }, { retry: true });

// Cancel or override the deadline for one call.
const controller = new AbortController();
await client.call("reports.export", {}, { signal: controller.signal, timeoutMs: 60_000 });
```

One session is opened lazily and shared by every call. A transport failure
closes it, so the next call reconnects. `client.close()` drops it immediately.

Failure classes:

| Error                | Meaning                                                |
| :------------------- | :----------------------------------------------------- |
| `BackendError`       | The backend refused the call; the problem is attached. |
| `RpcProtocolError`   | The response was not an envelope.                      |
| `RpcTimeoutError`    | The per-call deadline expired.                         |
| `RpcConnectionError` | No session delivered the call after all attempts.      |

Retry is opt-in per call because retrying a write can duplicate it. Durable
writes belong in [`@kerpa/queue`](../queue/README.md), which keeps an
idempotency key across retries and reloads.

## Transport

```ts
import { RpcTransport } from "@kerpa/rpc";

const transport = new RpcTransport(client);
await page.do(SomeCommand, payload); // BaseTransport owns command concurrency
```

`RpcTransport` extends `BaseTransport<RpcContext>` and exposes `client` as its
context, so every command reaches the same lazy session instead of opening a
socket of its own.

## Generated client

[`@kerpa/generate`](../generate/README.md) emits a typed `Client` over the same
call shape. It declares a structural `ClientInvoker`, and `RpcClient` satisfies
it, so the generated client imports no RPC implementation:

```ts
import { Client } from "./client.ts";

const client = new Client(rpc);
const saved = await client.products.create({ name: "Tea", price: 120 });
```

Paths are `"<table>.<operation>"` by default; `clientPrefix` and
`new Client(rpc, { prefix })` mount them under a dotted prefix.

## Classes

| Class                                                                          | Responsibility                                         |
| :----------------------------------------------------------------------------- | :----------------------------------------------------- |
| `RpcClient`                                                                    | Lazy session, decode, retry, timeout and cancellation. |
| `LazySession`                                                                  | At most one concurrent `open()`.                       |
| `EnvelopeDecoder`                                                              | Envelope validation and decoding.                      |
| `ReconnectPolicy` / `RpcDelay`                                                 | Retry timing and the delay seam.                       |
| `RpcDeadline`                                                                  | Combines a caller signal with one timeout.             |
| `RpcTransport`                                                                 | Network `BaseTransport`.                               |
| `BackendError` / `RpcProtocolError` / `RpcTimeoutError` / `RpcConnectionError` | Failure classes.                                       |

Types: `RpcEnvelope`, `RpcProblem`, `RpcCallOptions`, `RpcSession`,
`RpcSessionFactory`, `ReconnectOptions`.

## Runtime

The package imports `@kerpa/core` types and standard globals only
(`AbortController`, `AbortSignal`, timers). It never imports `node:*` or a
socket library.
