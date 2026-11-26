// Base for every generated table service.
//
// `call` is the only public entry point. It always resolves to a Result:
// `handle` returns validated failures, and the guard turns even an unexpected
// programmer error into a problem document instead of a rejection.
//
// The base is deliberately not tied to an RPC framework. A generated adapter
// can expose the same service over Cap'n Web or any other transport.

import { Guarded } from "./Guarded.js";
import type { Result } from "./types.js";

export abstract class TableService extends Guarded {
  protected abstract handle(input: unknown): Promise<Result<unknown>>;

  /** Never rejects. */
  call<T = unknown>(input: unknown): Promise<Result<T>> {
    return this.run(() => this.handle(input)) as Promise<Result<T>>;
  }
}
