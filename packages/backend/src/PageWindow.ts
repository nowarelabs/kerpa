// Validates page options and clamps them to the configured ceiling.

import type { DefaultProblemCode } from "./DefaultProblems";
import { PlanStage } from "./PlanStage";
import type { ProblemFactory } from "./ProblemFactory";
import { Results } from "./Results";
import type { Result } from "./types";

export class PageWindow extends PlanStage {
  static readonly DEFAULT_LIMIT = 50;
  static readonly MAX_LIMIT = 500;

  constructor(
    readonly defaultLimit: number = PageWindow.DEFAULT_LIMIT,
    readonly maxLimit: number = PageWindow.MAX_LIMIT,
    problems?: ProblemFactory<DefaultProblemCode>,
  ) {
    super(problems);
  }

  /** At least 1, at most `maxLimit`. */
  limit(value: unknown): Result<number> {
    const checked = this.integer(value, this.defaultLimit, "limit", 1);
    return checked.ok
      ? Results.ok(Math.min(checked.value, this.maxLimit))
      : checked;
  }

  /** At least 0. */
  offset(value: unknown): Result<number> {
    return this.integer(value, 0, "offset", 0);
  }

  private integer(
    value: unknown,
    fallback: number,
    field: string,
    minimum: number,
  ): Result<number> {
    if (value === undefined) return Results.ok(fallback);
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < minimum
    ) {
      return this.rejectField(
        field,
        "VALIDATION_ERROR",
        `"${field}" must be an integer greater than or equal to ${minimum}.`,
        `Expected an integer >= ${minimum}.`,
      );
    }
    return Results.ok(value);
  }
}
