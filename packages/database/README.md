# `@kerpa/database`

Transport pieces that sit between a Kerpa backend and a concrete database
process. The kernel ([`@kerpa/backend`](../backend/README.md)) owns the
`Database` class and the `SqlClient` contract; this package implements that
contract for an HTTP SQL endpoint, adds JSON-aware parameter binding, and
provides the Cap'n Web adapter that generated services are returned through.

Some runtimes cannot host a database in-process. They start a database process
next to the Worker and reach it through a loopback service binding. The wire
format assumed here is intentionally tiny: one statement, an atomic batch, and a
multi-statement exec. A database that serves those three routes needs no
adapter for Kerpa's generated queries.

## What is in the package

| Export              | Role                                                                        |
| ------------------- | --------------------------------------------------------------------------- |
| `HttpSqlClient`     | A `Client` implementation over an HTTP SQL endpoint; never rejects (`Result`) |
| `HttpSqlEndpoint`   | The low-level driver: `prepare()`, `batch()`, `exec()` against `/query`, `/batch`, `/exec` |
| `HttpSqlStatement`  | A statement with its bound values; `bind()` returns a new one                |
| `createHttpDatabase`| One-call factory returning a `SqlDatabase` wired to a workerd service binding |
| `SqlDatabase`       | The `Database` subclass projects bind against; serialises arrays/objects as JSON |
| `ServiceTarget`     | Thin `RpcTarget` wrapper that carries one table service across Cap'n Web      |
| `bindQuery`         | Binds a named-parameter typed query into a positional statement               |
| `serialiseSqlParam` | Turns structured values into the JSON text a column stores                    |
| `firstRow`          | Reads the first row of a `ResultSet` or `null`                                |

## Wiring a worker to an external database

```ts
import { createHttpDatabase } from "@kerpa/database";

// env.DB is a workerd service binding to the database process.
const db = createHttpDatabase(env.DB);

const order = await db.attempt(ordersQueries.getById, [id]);
if (!order.ok) return order.problem; // RFC 9457, mapped by the guard
```

`createHttpDatabase` composes the three layers: an `HttpSqlEndpoint` over the
service binding, an `HttpSqlClient` implementing the kernel's `Client` contract,
and a `SqlDatabase` that maps driver and SQL failures through the supplied
`Guard` into problem documents. Nothing about a transaction is invented:
`batch()` is one database transaction and aborts the whole batch if any
statement fails, which is the only atomic primitive this transport offers.

## The wire format

- `POST /query` — `{ sql, args }` → `{ columns, rows, rowsAffected, lastInsertRowid }`
- `POST /batch` — `{ statements: [{ sql, args }] }` → one result set per statement, in order
- `POST /exec` — `{ sql }` for multi-statement scripts (migrations, seeds)

Values cross JSON with two rules that keep types reversible:

- **BLOBs** travel as `{ "blob": "<base64>" }`. A plain base64 string would be
  indistinguishable from TEXT that happens to look like base64, so the tag is
  load-bearing in both directions.
- **Dates** bind as INTEGER milliseconds since the epoch, matching what a
  STRICT schema column expects; booleans bind as `0`/`1`.

Only positional (`?`) parameters are supported on this transport — bind an
array of values. Named parameters are resolved client-side by `bindQuery`,
which reads `q.paramNames` in order so the argument list can never drift from
the SQL text. Arrays and plain objects become JSON text; that is the contract a
column typed as JSON expects.

Errors come back as `{ error: { code, message } }`. The database's own message
text is preserved so a custom `fromError()` can read the constraint out of it,
and a duplicate key still maps to a duplicate-field problem.

## Returning a service over Cap'n Web

Generated services extend Kerpa's transport-neutral `TableService`: they hold
the database, validate input and never reject. Cap'n Web still needs an
`RpcTarget` stub to hand a caller, so `ServiceTarget` is the thin adapter that
carries one service across the wire. Keeping the two apart means generated
code stays usable from HTTP or in-process callers too.

```ts
import { ServiceTarget } from "@kerpa/database";

class OrdersCell extends RpcTarget {
  orders(): ServiceTarget {
    return new ServiceTarget(new OrdersService(this.db));
  }
}
```

## Development

```bash
pnpm --filter @kerpa/database test        # vp test
pnpm --filter @kerpa/database typecheck   # tsc --noEmit
```

Part of the Kerpa monorepo; see the [root README](../../README.md) for how the
runtime fits together.
