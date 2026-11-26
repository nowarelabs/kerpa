// The base of every planning stage.
//
// A stage validates untrusted input and rejects what is wrong with a problem
// document instead of a throw. This class holds the one thing they share: how a
// rejection is built.

import type { DefaultProblemCode } from "./DefaultProblems";
import { ProblemFactory } from "./ProblemFactory";
import { Results } from "./Results";
import type { ProblemFieldError, Result } from "./types";

export abstract class PlanStage {
  constructor(
    protected readonly problems: ProblemFactory<DefaultProblemCode> = ProblemFactory.standard,
  ) {}

  /** A failed Result carrying a problem and any field-level errors. */
  protected reject<T = never>(
    code: DefaultProblemCode,
    detail: string,
    errors?: ProblemFieldError[],
  ): Result<T> {
    return Results.fail(
      this.problems.problem(code, detail, errors ? { errors } : {}),
    );
  }

  /** A failed Result with one field error. `detail` defaults to the summary. */
  protected rejectField<T = never>(
    field: string,
    code: DefaultProblemCode,
    summary: string,
    detail: string = summary,
  ): Result<T> {
    return this.reject(code, summary, [
      this.problems.fieldProblem(field, code, detail),
    ]);
  }
}
