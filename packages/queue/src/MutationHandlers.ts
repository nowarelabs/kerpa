// Named mutation handlers.
//
// A registry keeps handler lookup explicit and fails before an unknown mutation
// reaches persistent storage, where it would become an undeliverable dead
// letter with no code to fix.

import { QueueError } from "./QueueError.js";
import type { MutationHandler } from "./MutationHandler.js";

export class MutationHandlers {
  readonly #handlers = new Map<string, MutationHandler>();

  register<TPayload, TResult>(
    name: string,
    handler: MutationHandler<TPayload, TResult>,
  ): this {
    this.#handlers.set(name, handler as MutationHandler);
    return this;
  }

  has(name: string): boolean {
    return this.#handlers.has(name);
  }

  get(name: string): MutationHandler {
    const handler = this.#handlers.get(name);
    if (handler === undefined) {
      throw new QueueError("UNKNOWN_HANDLER", `No handler is registered for "${name}".`);
    }
    return handler;
  }

  names(): string[] {
    return [...this.#handlers.keys()];
  }

  clear(): void {
    this.#handlers.clear();
  }
}
