// Tables whose writes belong to a use case rather than generic CRUD.

import type { DefaultProblemCode } from "./DefaultProblems";
import { PlanStage } from "./PlanStage";
import type { ProblemFactory } from "./ProblemFactory";
import { Results } from "./Results";
import type { TableMeta } from "./table";
import type { Result } from "./types";

export class WriteGate extends PlanStage {
  constructor(
    private readonly blocked: Record<string, readonly string[]>,
    problems?: ProblemFactory<DefaultProblemCode>,
  ) {
    super(problems);
  }

  assert(meta: TableMeta, operation: string): Result<true> {
    if (this.blocked[meta.name]?.includes(operation)) {
      return this.reject(
        "FORBIDDEN_ERROR",
        `${meta.name}.${operation} is internal; use the use case that owns it.`,
      );
    }
    return Results.ok(true);
  }
}
