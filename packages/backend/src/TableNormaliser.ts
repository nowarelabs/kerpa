// Applies a table's declared normaliser tags before values are bound.

import type { DefaultProblemCode } from "./DefaultProblems.js";
import type { NormaliserRegistry } from "./NormaliserRegistry.js";
import { PlanStage } from "./PlanStage.js";
import type { ProblemFactory } from "./ProblemFactory.js";
import { Results } from "./Results.js";
import type { TableMeta } from "./table.js";
import type { Result } from "./types.js";

export class TableNormaliser extends PlanStage {
  constructor(
    private readonly registry: NormaliserRegistry,
    problems?: ProblemFactory<DefaultProblemCode>,
  ) {
    super(problems);
  }

  value(meta: TableMeta, column: string, value: unknown): Result<unknown> {
    const tag = meta.normalisers?.[column];
    if (tag === undefined) return Results.ok(value);
    if (!this.registry.has(tag)) {
      return this.reject(
        "INTERNAL_ERROR",
        `Unknown normaliser "${tag}" on ${meta.name}.${column}. Register it in the planner options.`,
      );
    }
    return Results.ok(this.registry.apply(tag, value));
  }

  /** Normalises a row without mutating the caller's object. */
  row(meta: TableMeta, row: Record<string, unknown>): Result<Record<string, unknown>> {
    if (meta.normalisers === undefined) return Results.ok(row);

    const next: Record<string, unknown> = { ...row };
    for (const column of Object.keys(meta.normalisers)) {
      if (next[column] === undefined) continue;
      const value = this.value(meta, column, next[column]);
      if (!value.ok) return value;
      next[column] = value.value;
    }
    return Results.ok(next);
  }
}
