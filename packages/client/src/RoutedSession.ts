// A Cap'n Web root adapted to `@kerpa/rpc`'s session interface.
//
// The only socket-specific part is the root object and its `[Symbol.dispose]`.
// The router turns a dotted path into one call on that root, and this class
// keeps the abort contract `RpcClient` expects.

import { RpcConnectionError } from "@kerpa/rpc/errors";
import type { RpcSession } from "@kerpa/rpc/types";

import type { PathRouter } from "./PathRouter.js";

/** A root stub that releases its connection. */
export interface DisposableRoot {
  [Symbol.dispose](): void;
}

export class RoutedSession<TRoot extends DisposableRoot> implements RpcSession {
  readonly #root: TRoot;
  readonly #router: PathRouter<TRoot>;
  #closed = false;

  constructor(root: TRoot, router: PathRouter<TRoot>) {
    this.#root = root;
    this.#router = router;
  }

  get closed(): boolean {
    return this.#closed;
  }

  async invoke(path: string, args: readonly unknown[], signal: AbortSignal): Promise<unknown> {
    if (signal.aborted) throw signal.reason ?? new RpcConnectionError(path);

    const value = await this.#router.dispatch(this.#root, path, args);

    if (signal.aborted) throw signal.reason ?? new RpcConnectionError(path);
    return value;
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#root[Symbol.dispose]();
  }
}
