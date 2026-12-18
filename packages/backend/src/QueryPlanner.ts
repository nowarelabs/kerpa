// Count + page queries: equality filters and a whitelisted ORDER BY.

import type { DefaultProblemCode } from "./DefaultProblems.js";
import { PageWindow } from "./PageWindow.js";
import { PlanStage } from "./PlanStage.js";
import type { ProblemFactory } from "./ProblemFactory.js";
import { Results } from "./Results.js";
import { RpcInput } from "./RpcInput.js";
import { Scopes, type Scope } from "./Scope.js";
import { SqlIdentifier } from "./SqlIdentifier.js";
import type { SqlValue } from "./SqlTypes.js";
import { TableCodecs } from "./TableCodecs.js";
import { TableInput } from "./TableInput.js";
import { TableNormaliser } from "./TableNormaliser.js";
import type { QueryPlans } from "./plans.js";
import type { QueryInput, TableMeta } from "./table.js";
import type { Result } from "./types.js";

interface Filter {
  sql: string;
  args: SqlValue[];
}

export class QueryPlanner extends PlanStage {
  constructor(
    private readonly normaliser: TableNormaliser,
    private readonly window: PageWindow,
    problems?: ProblemFactory<DefaultProblemCode>,
  ) {
    super(problems);
  }

  plan<Row>(
    meta: TableMeta,
    input: QueryInput<Row> | null | undefined,
    scope?: Scope | null,
  ): Result<QueryPlans> {
    const table = new TableInput(meta, this.problems);

    const object = table.object(input ?? {}, "input");
    if (!object.ok) return object;

    const filter = this.filter(meta, table, object.value.where);
    if (!filter.ok) return filter;

    const scoped = Scopes.clause(scope);
    if (scoped.sql !== "") {
      filter.value.sql += filter.value.sql === "" ? scoped.sql.replace(/^ AND /, " WHERE ") : scoped.sql;
      filter.value.args.push(...scoped.args);
    }

    const order = this.order(meta, table, object.value.orderBy);
    if (!order.ok) return order;

    const limit = this.window.limit(object.value.limit);
    if (!limit.ok) return limit;
    const offset = this.window.offset(object.value.offset);
    if (!offset.ok) return offset;

    const from = SqlIdentifier.quote(meta.name);
    return Results.ok({
      countSql: `SELECT COUNT(*) AS total FROM ${from}${filter.value.sql}`,
      countArgs: filter.value.args,
      selectSql: `SELECT * FROM ${from}${filter.value.sql}${order.value} LIMIT ? OFFSET ?`,
      selectArgs: [...filter.value.args, limit.value, offset.value],
      limit: limit.value,
      offset: offset.value,
    });
  }

  private filter(meta: TableMeta, table: TableInput, where: unknown): Result<Filter> {
    const names = table.columns(where, "where");
    if (!names.ok) return names;

    const row = (where ?? {}) as Record<string, unknown>;
    const parts: string[] = [];
    const args: SqlValue[] = [];

    for (const name of names.value) {
      const normalised = this.normaliser.value(meta, name, row[name]);
      if (!normalised.ok) return normalised;

      const value = table.value(TableCodecs.bind(meta, name, normalised.value), name);
      if (!value.ok) return value;

      if (value.value === null) {
        parts.push(`${SqlIdentifier.quote(name)} IS NULL`);
      } else {
        parts.push(`${SqlIdentifier.quote(name)} = ?`);
        args.push(value.value);
      }
    }

    return Results.ok({
      sql: parts.length ? ` WHERE ${parts.join(" AND ")}` : "",
      args,
    });
  }

  private order(meta: TableMeta, table: TableInput, orderBy: unknown): Result<string> {
    const primaryKey = this.primaryKeyOrder(meta);
    if (orderBy === undefined) {
      return Results.ok(` ORDER BY ${primaryKey}`);
    }

    const column =
      typeof orderBy === "string"
        ? orderBy
        : RpcInput.isRecord(orderBy)
          ? orderBy.column
          : undefined;
    const direction =
      typeof orderBy === "string"
        ? "asc"
        : RpcInput.isRecord(orderBy)
          ? (orderBy.direction ?? "asc")
          : undefined;

    const quoted = table.column(column);
    if (!quoted.ok) return quoted;

    if (direction !== "asc" && direction !== "desc") {
      return this.rejectField(
        "orderBy.direction",
        "VALIDATION_ERROR",
        `"orderBy.direction" must be "asc" or "desc".`,
        'Expected "asc" or "desc".',
      );
    }

    const tieBreakers = meta.primaryKey
      .filter((name) => name !== column)
      .map((name) => `${SqlIdentifier.quote(name)} ASC`);
    return Results.ok(
      ` ORDER BY ${[`${quoted.value} ${direction.toUpperCase()}`, ...tieBreakers].join(", ")}`,
    );
  }

  private primaryKeyOrder(meta: TableMeta): string {
    return meta.primaryKey.map((name) => `${SqlIdentifier.quote(name)} ASC`).join(", ");
  }
}
