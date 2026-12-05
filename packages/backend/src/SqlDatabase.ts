// The database wrapper a project's domain layer binds against.
//
// Kerpa's core `Database` binds only the scalar values SQL understands. A Kerpa
// project stores structured values (an array of lines, an outbox payload) as
// JSON text, so `query()` here serialises an array or plain object before
// binding. Everything else — results, problem mapping, the atomic `batch()` —
// is the kernel's.

import { Database as CoreDatabase } from "./Database.js";
import { Guard } from "./Guard.js";
import { Results } from "./Results.js";
import { bindQuery } from "./SqlParams.js";
import {
  type Cardinality,
  type Materialize,
  type SqlQuery,
} from "./SqlQuery.js";
import { type SqlClient } from "./SqlTypes.js";
import { type ProblemDetails, type ProblemInit, type Result } from "./types.js";

/** The slice of a `ProblemFactory` this wrapper needs. */
export interface ProblemSource {
  problem(code: string, detail: string, init?: ProblemInit): ProblemDetails;
}

export class SqlDatabase extends CoreDatabase {
  readonly #problems: ProblemSource;

  constructor(
    client: SqlClient,
    problems: ProblemSource,
    guard: Guard = Guard.standard,
  ) {
    super(client, guard);
    this.#problems = problems;
  }

  /**
   * Runs a typed `.sql` query with JSON-aware parameter binding.
   *
   * This is the only behavioural difference from the core database: a
   * structured parameter is serialised instead of rejected.
   */
  override query<P, R, C extends Cardinality>(
    q: SqlQuery<P, R, C>,
    params: P,
  ): Promise<Result<Materialize<R, C>>> {
    return this.attempt(async (db) => {
      const bound = bindQuery(q, params);

      switch (q.cardinality) {
        case "many":
          return (await db.all<R>(bound.sql, bound.args)) as Result<Materialize<R, C>>;
        case "maybeOne": {
          const rows = await db.all<R>(bound.sql, bound.args);
          if (!rows.ok) return rows as Result<Materialize<R, C>>;
          if (rows.value.length > 1) {
            return Results.fail(this.cardinalityProblem(rows.value.length));
          }
          return Results.ok((rows.value[0] ?? null) as Materialize<R, C>);
        }
        case "one": {
          const rows = await db.all<R>(bound.sql, bound.args);
          if (!rows.ok) return rows as Result<Materialize<R, C>>;
          if (rows.value.length === 0) {
            return Results.fail(
              this.#problems.problem("RESOURCE_NOT_FOUND", "Expected one row, got none."),
            );
          }
          if (rows.value.length > 1) {
            return Results.fail(this.cardinalityProblem(rows.value.length));
          }
          return Results.ok(rows.value[0] as Materialize<R, C>);
        }
        case "exec": {
          const run = await db.run(bound.sql, bound.args);
          if (!run.ok) return run as Result<Materialize<R, C>>;
          return Results.ok(run.value as Materialize<R, C>);
        }
      }
    });
  }

  private cardinalityProblem(count: number) {
    return this.#problems.problem(
      "INVALID_STATE_TRANSITION",
      `Expected at most one row, got ${count}.`,
    );
  }
}
