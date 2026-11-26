// Runs code so that nothing ever rejects.
//
// A Cap'n Web call that throws becomes a rejected promise on the client. A guard
// turns every throw into a failed `Result` instead.

import { ProblemFactory } from "./ProblemFactory.js";
import { Results } from "./Results.js";
import type { Result } from "./types.js";

export class Guard {
  static readonly standard = new Guard(ProblemFactory.standard);

  constructor(private readonly problems: Pick<ProblemFactory, "fromError">) {}

  /** Runs a plain function and wraps its return value. */
  attempt<T>(fn: () => T): Result<T> {
    try {
      return Results.ok(fn());
    } catch (error) {
      return Results.fail(this.problems.fromError(error));
    }
  }

  /** Runs an async function and wraps its resolved value. */
  async attemptAsync<T>(fn: () => Promise<T>): Promise<Result<T>> {
    try {
      return Results.ok(await fn());
    } catch (error) {
      return Results.fail(this.problems.fromError(error));
    }
  }

  /** Runs an operation that already returns a `Result` and catches what it throws. */
  async settle<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    try {
      return await fn();
    } catch (error) {
      return Results.fail(this.problems.fromError(error));
    }
  }
}
