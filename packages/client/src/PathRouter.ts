// Dotted paths to one backend capability.
//
// A Cap'n Web root is an object graph, not a flat call surface. The router is
// the one place that knows the shape of that graph: the application declares a
// handler per dotted path, and the session adapter invokes the handler with the
// root stub and the call arguments.

import { RpcProtocolError } from "@kerpa/rpc/errors";

/** One dotted path handler. */
export type PathHandler<TRoot> = (root: TRoot, args: readonly unknown[]) => unknown;

export class PathRouter<TRoot> {
  readonly #handlers = new Map<string, PathHandler<TRoot>>();

  /** Register one path. Registering the same path twice replaces it. */
  route(path: string, handler: PathHandler<TRoot>): this {
    this.#handlers.set(path, handler);
    return this;
  }

  /** Register a whole table, for example every method of one capability. */
  routeAll(handlers: Record<string, PathHandler<TRoot>>): this {
    for (const [path, handler] of Object.entries(handlers)) this.route(path, handler);
    return this;
  }

  /**
   * Register dotted paths with one generic resolver.
   *
   * `"sales.create"` becomes `root.sales.create(args[0])`. This is the router a
   * generated client uses: the path list is generated, the dispatch is not
   * repeated per method.
   */
  routeGenerated(paths: readonly string[]): this {
    for (const path of paths) {
      this.route(path, (root, args) => {
        const segments = path.split(".");
        let target = root as unknown as Record<string, unknown>;
        for (const segment of segments.slice(0, -1)) {
          target = target[segment] as Record<string, unknown>;
        }
        const method = target[segments.at(-1)!];
        if (typeof method !== "function") {
          throw new RpcProtocolError(path);
        }
        return (method as (...input: readonly unknown[]) => unknown).apply(target, args);
      });
    }
    return this;
  }

  has(path: string): boolean {
    return this.#handlers.has(path);
  }

  paths(): string[] {
    return [...this.#handlers.keys()];
  }

  dispatch(root: TRoot, path: string, args: readonly unknown[]): unknown {
    const handler = this.#handlers.get(path);
    if (handler === undefined) throw new RpcProtocolError(path);
    return handler(root, args);
  }
}
