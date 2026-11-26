/** A refused backend envelope, carrying the RFC 9457-shaped problem. */
import type { RpcProblem } from "./types.js";

export class BackendError extends Error {
  readonly problem: RpcProblem;

  constructor(problem: RpcProblem) {
    super(problem.detail || problem.title || problem.code);
    this.name = "BackendError";
    this.problem = problem;
  }

  get code(): string {
    return this.problem.code;
  }

  get status(): number | undefined {
    return this.problem.status;
  }
}
