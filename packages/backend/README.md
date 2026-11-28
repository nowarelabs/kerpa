# `@kerpa/backend`

The backend kernel shared by generated Kerpa services, written to be served by a
Cap'n Web server on the workerd runtime.

It owns the parts every project would otherwise copy: RFC 9457 problem
documents, a `Result` type that never throws across an RPC boundary, a narrow
SQLite-shaped database surface, table metadata, validated SQL planners, and the
`TableService` / `UseCase` / `CellBase` bases.

It deliberately owns **no** domain policy. Normalisers, generated defaults,
write restrictions, migrations and seeds are supplied by the application.

## How it is organised

Every behaviour is a class, one per file, and every class does one thing. There
are no free functions. Shared behaviour sits in a base class and variation sits
in subclasses:

| Base           | Subclasses and users                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `Guarded`      | `TableService`, `UseCase`, `CellBase`: hold a `Database`, answer through `run()`                                               |
| `PlanStage`    | `TableInput`, `TableNormaliser`, `WriteGate`, `PageWindow`, `QueryPlanner`, `Planner`: validate input and reject with problems |
| `BaseExecutor` | `Database`: supplies `all`, `get`, `run`, `exec` over two primitives                                                           |

`Result<T>` stays plain data (`{ ok, value } | { ok, problem }`), because a class
instance would not survive Cap'n Web serialisation. `Results` builds it.

## Result and problems

```ts
import { Results, ProblemFactory, type Result } from "@kerpa/backend";

const problems = ProblemFactory.standard;

function validate(input: unknown): Result<string> {
  if (typeof input !== "string") {
    return Results.fail(problems.problem("VALIDATION_ERROR", "Expected a string."));
  }
  return Results.ok(input);
}
```

`Guard.standard.settle()` turns even an unexpected throw into a failed `Result`,
so a Cap'n Web call never rejects. `HttpResponses.problem()` and
`HttpResponses.result()` serialise the same document as `application/problem+json`.

Applications with their own codes build a factory and a guard around it:

```ts
import { DefaultProblems, Guard, ProblemFactory } from "@kerpa/backend";

export const problems = new ProblemFactory({
  prefix: "https://example.com/problems/",
  problems: {
    ...DefaultProblems.catalog,
    OUT_OF_CHEESE: {
      status: 409,
      title: "Out of cheese",
      slug: "out-of-cheese",
    },
  },
});
export const guard = new Guard(problems);
```

## Database

`Database` wraps a platform `SqlClient`. A driver implements `execute`,
`batch`, `executeMultiple`, `close` and `closed`; the kernel supplies
`all`, `get`, `run` and `exec`, each returning a `Result`.

```ts
import { Database } from "@kerpa/backend";

const db = new Database(client);
const rows = await db.all<{ id: string }>('SELECT "id" FROM "products"');
```

Typed `.sql` modules add named parameters and exact cardinalities without
changing the driver boundary:

```ts
import getUser from "./db/queries/get-user.sql";

const result = await db.query(getUser, { id: "prod_123" });
```

`many` returns every row, `maybeOne` returns a row or `null`, `one` requires
exactly one row, and `exec` returns the affected-row count. Binding failures and
driver exceptions become failed `Result` values.

### Local SQLite

Node services use the separate local entry point:

```ts
import { openDatabase } from "@kerpa/backend/sqlite";

const db = await openDatabase();
try {
  const result = await db.query(getUser, { id: "prod_123" });
} finally {
  db.close();
}
```

The defaults are project root `process.cwd()`, database
`.kerpa/db.sqlite3`, and flat migrations in `src/db/migrations`. Migration files
are applied in code-point order, atomically, with immutable SHA-256 checksums.
Startup failures throw; ordinary database operations return `Result`.

The root `@kerpa/backend` export stays worker-safe. `node:sqlite`, filesystem
access, and migration tooling are only reachable through
`@kerpa/backend/sqlite`.

### Mutations and atomic batches

A planner returns validated SQL and positional arguments. Execute an insert,
update, or upsert plan with `get()` because each plan includes `RETURNING *`:

```ts
import { planner } from "./planner.ts";
import { table, type PostsRow } from "./tables/posts.ts";

const plan = planner.insertPlan(table, { title: "Hello" });
if (!plan.ok) throw new Error(plan.problem.detail);

const saved = await db.get<PostsRow>(plan.value.sql, plan.value.args);
if (!saved.ok) throw new Error(saved.problem.detail);
if (!saved.value) throw new Error("The insert did not return a row.");

console.log(saved.value.id, saved.value.created_at);
```

Generated create and update services perform this same sequence. Generated
`NewRow` types are optional exactly where `TableInput.complete()` permits an
omission: nullable columns, application defaults, and database-filled columns.
Computed columns appear in row types but not in create, update, or upsert input.
Upserts require the primary key explicitly and do not overwrite an existing
row's application-generated defaults.

Use `batch()` for a group of statements that must commit or roll back together.
Typed `.sql` modules can be bound without executing them:

```ts
import createPost from "./db/queries/create-post.sql";
import createPostAudit from "./db/queries/create-post-audit.sql";

const batch = await db.batch([
  db.bind(createPost, { title: "Hello", body: "First post" }),
  db.bind(createPostAudit, { action: "post.created" }),
]);
if (!batch.ok) throw new Error(batch.problem.detail);
```

The local SQLite driver runs the entire batch in one transaction. A constraint
failure returns a failed `Result` and leaves no partial writes. `batch()` returns
raw `ResultSet` values; use `RowDecoder` when a statement has `RETURNING`.
Separate service calls are not automatically part of a batch or transaction.

## Tables and planners

`TableMeta` is generated data: table name, columns, primary key, nullable
columns, generated defaults and normaliser tags. `Planner` validates caller
input against that metadata and returns SQL plus bound arguments.

```ts
import { NormaliserRegistry, Normalisers, Planner } from "@kerpa/backend";

export const planner = new Planner({
  normalisers: NormaliserRegistry.builtIn.extend({
    phone: (value) => Normalisers.phone(value, "254"),
  }),
  blockedWrites: { outbound_events: ["create", "update", "delete"] },
});
```

Unknown columns, missing required fields, invalid page options and unknown
normaliser tags all become problem documents rather than throws.
`Planner.standard` is the planner with built-in normalisers and no blocked writes.

`TableMeta` separates four write concerns: `writable` columns accepted from
callers, `generated` columns that SQLite computes, `databaseDefaults` columns
SQLite fills when omitted, and application `defaults` filled by the planner.
That distinction is what keeps generated input types and runtime validation in
agreement.

Generated query services support equality filters, one sort column, and offset
pagination. The default order is the primary key; a caller-selected order is
quoted only after it is checked against table metadata. Joins, ranges, grouped
aggregates, CTEs, window functions, and keyset pagination belong in typed `.sql`
queries. The generated count and page queries are separate reads, not a snapshot.

## Services

`@kerpa/generate` creates the table services and RPC adapters. A generated
service is constructed with the same `Database` and called through `call()`:

```ts
import { ProductsReadService } from "./services/products/read.service.ts";

const service = new ProductsReadService(db);
const result = await service.call({ id: "prod_123" });

if (result.ok) {
  console.log(result.value);
} else {
  console.log(result.problem.code, result.problem.detail);
}
```

`TableService` is the base for custom table operations. Implement
`handle(input)` and return a `Result`; `call()` guards the invocation so even an
unexpected throw becomes a problem document. `UseCase` provides the same
boundary for logic that spans tables. `CellBase` supplies the scope and guard a
Durable Object-style scheduler needs without importing a platform.

## Boundaries

- `Result` is the error boundary for ordinary operations; startup and migration
  failures from `openDatabase()` still throw so a service does not boot against
  an unusable schema.
- The root package is worker-safe, but it does not choose a worker database
  driver. Applications provide a `SqlClient`; the bundled local driver uses
  Node's `node:sqlite` and is available only from `@kerpa/backend/sqlite`.
- `batch()` is the only atomic primitive exposed by `Database`. There is no
  ambient transaction or nested-service transaction.
- Generated table services cover single-column primary keys. Composite-key and
  keyless tables need custom queries or services.
- SQLite remains the source of truth for constraints and storage types. The
  planner validates shape and bindability, while SQLite enforces `NOT NULL`,
  `UNIQUE`, foreign keys, checks, generated expressions, and indexes at runtime.
