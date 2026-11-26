// Builds the two shapes of `Result`. Results never throw across an RPC boundary.

import type { ProblemDetails, Result } from "./types.js";

export class Results {
  static ok<T>(value: T): Result<T> {
    return { ok: true, value };
  }

  static fail<T = never>(problem: ProblemDetails): Result<T> {
    return { ok: false, problem };
  }
}
