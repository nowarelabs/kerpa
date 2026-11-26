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
    return Results.fail(
      problems.problem("VALIDATION_ERROR", "Expected a string."),
    );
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
const db = new Database(client);
const rows = await db.all<{ id: string }>('SELECT "id" FROM "products"');
```

The surface is intentionally SQLite-narrow: positional `?` parameters and
`batch()` as the atomic unit. D1, a local SQLite process or any HTTP SQL
endpoint can implement `SqlClient`.

## Tables and planners

`TableMeta` is generated data: table name, columns, primary key, nullable
columns, generated defaults and normaliser tags. `Planner` validates caller
input against that metadata and returns SQL plus bound arguments.

```ts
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

## Services

```ts
export class ProductsCreateService extends TableService {
  protected async handle(input: ProductsNewRow): Promise<Result<ProductsRow>> {
    // planner + this.db
  }
}
```

`call()` is the only public entry point and never rejects. `UseCase` is the same
guard for logic that is not one table's CRUD. `CellBase` supplies the scope and
guard a Durable Object-style scheduler needs without importing a platform.
