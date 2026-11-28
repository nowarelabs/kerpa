// A platform `SqlClient` plus the typed helpers.
//
// Every method returns a Result. Database failures are mapped to RFC 9457
// problem documents, so callers never receive an exception.

import { BaseExecutor } from "./BaseExecutor.js";
import { Guard } from "./Guard.js";
import { ProblemFactory } from "./ProblemFactory.js";
import { Results } from "./Results.js";
import {
  analyseSql,
  QueryBinder,
  type Cardinality,
  type Materialize,
  type SqlQuery,
  type SqlToken,
} from "./SqlQuery.js";
import type { InStatement, ResultSet, SqlClient, SqlValue } from "./SqlTypes.js";
import type { ProblemDetails, Result } from "./types.js";

export class Database extends BaseExecutor {
  readonly client: SqlClient;
  private readonly guard: Guard;

  constructor(client: SqlClient, guard: Guard = Guard.standard) {
    super();
    this.client = client;
    this.guard = guard;
  }

  /** Binds a typed `.sql` query into a positional `InStatement` for `batch()`. */
  bind<P>(q: SqlQuery<P, unknown, Cardinality>, params: P): InStatement {
    return QueryBinder.toStatement(q, params);
  }

  /**
   * Executes a typed `.sql` query inferred by `@kerpa/sql-mapper` and returns
   * a `Result` shaped by its cardinality (`many`, `one`, `maybeOne`, `exec`).
   */
  query<P, R, C extends Cardinality>(
    q: SqlQuery<P, R, C>,
    params: P,
  ): Promise<Result<Materialize<R, C>>> {
    return this.guard.settle(async () => {
      const bound = QueryBinder.bind(q, params);

      switch (q.cardinality) {
        case "many":
          return (await this.all<R>(bound.sql, bound.args)) as Result<Materialize<R, C>>;
        case "maybeOne": {
          const rows = await this.probe<R>(bound.sql, bound.args);
          if (!rows.ok) return rows as Result<Materialize<R, C>>;
          if (rows.value.length > 1) return Results.fail(cardinalityProblem(rows.value.length));
          return Results.ok((rows.value[0] ?? null) as Materialize<R, C>);
        }
        case "one": {
          const rows = await this.probe<R>(bound.sql, bound.args);
          if (!rows.ok) return rows as Result<Materialize<R, C>>;
          if (rows.value.length === 0) {
            return Results.fail(
              ProblemFactory.standard.problem("RESOURCE_NOT_FOUND", "Expected one row, got none."),
            );
          }
          if (rows.value.length > 1) return Results.fail(cardinalityProblem(rows.value.length));
          return Results.ok(rows.value[0] as Materialize<R, C>);
        }
        case "exec":
          return (await this.run(bound.sql, bound.args)) as Result<Materialize<R, C>>;
      }
    });
  }

  protected execute(sql: string, args: SqlValue[]): Promise<Result<ResultSet>> {
    return this.guard.settle(async () => this.client.execute({ sql, args }));
  }

  private async probe<T>(sql: string, args: SqlValue[]): Promise<Result<T[]>> {
    const analysis = analyseSql(sql, { allowPositional: true });
    const last = analysis.tokens.at(-1);
    const end = last?.kind === "semicolon" ? last.start : (last?.end ?? 0);
    const statement = analysis.sql.slice(0, end).trimEnd();
    const first = analysis.tokens[0];
    const kind = first?.kind === "word" ? first.value.toLowerCase() : "";
    if (
      (kind !== "select" && kind !== "values" && kind !== "with") ||
      !isReadStatement(analysis.tokens)
    ) {
      return this.all<T>(analysis.sql, args);
    }
    return this.all<T>(`SELECT * FROM (${statement}\n) AS _kerpa_probe LIMIT 2`, args);
  }

  protected executeMultiple(sql: string): Promise<Result<void>> {
    return this.guard.settle(async () => this.client.executeMultiple(sql));
  }

  /**
   * Runs the statements as one atomic batch. Prefer this over issuing the
   * statements one at a time when they must all succeed or all roll back.
   */
  batch(stmts: Array<InStatement>): Promise<Result<Array<ResultSet>>> {
    return this.guard.settle(async () => this.client.batch(stmts));
  }

  close(): void {
    this.client.close();
  }

  get closed(): boolean {
    return this.client.closed;
  }

  /** Runs an operation against this database and maps throws to a failure. */
  attempt<T>(operation: (db: Database) => Promise<Result<T>>): Promise<Result<T>> {
    return this.guard.settle(() => operation(this));
  }
}

function cardinalityProblem(count: number): ProblemDetails {
  return ProblemFactory.standard.problem(
    "INVALID_STATE_TRANSITION",
    `Expected at most one row, got ${count}.`,
  );
}

function isReadStatement(tokens: readonly SqlToken[]): boolean {
  let depth = 0;
  for (const token of tokens) {
    if (token.kind === "symbol") {
      if (token.value === "(") depth += 1;
      if (token.value === ")") depth -= 1;
    }
    if (
      depth === 0 &&
      token.kind === "word" &&
      ["insert", "update", "delete", "replace"].includes(token.value.toLowerCase())
    ) {
      return false;
    }
  }
  return true;
}
