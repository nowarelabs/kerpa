// The base of everything that holds a `Database` and answers callers.
//
// `run` is the one door out: an operation that returns a Result is settled
// through the guard, so an unexpected throw becomes an RFC 9457 problem instead
// of a rejected RPC call.

import type { Database } from "./Database.js";
import { Guard } from "./Guard.js";
import type { Result } from "./types.js";

export abstract class Guarded {
  protected readonly db: Database;
  protected readonly guard: Guard;

  constructor(db: Database, guard: Guard = Guard.standard) {
    this.db = db;
    this.guard = guard;
  }

  protected run<T>(operation: () => Promise<Result<T>>): Promise<Result<T>> {
    return this.guard.settle(operation);
  }
}
