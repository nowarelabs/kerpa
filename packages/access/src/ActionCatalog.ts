// The set of actions an application recognizes.
//
// The catalog is closed on purpose: `AccessPolicy` denies an action it does not
// know, so a typo in a route requirement fails closed instead of matching a
// role grant by accident.

import { AccessError } from "./AccessError.js";
import type { ActionDefinition, ActionOptions } from "./types.js";

const NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;

export class ActionCatalog {
  readonly #actions = new Map<string, ActionDefinition>();

  define(name: string, options: ActionOptions = {}): this {
    if (!NAME.test(name)) {
      throw new AccessError(
        "INVALID_ACTION",
        `Action name ${JSON.stringify(name)} must start with a letter or underscore.`,
      );
    }
    if (this.#actions.has(name)) {
      throw new AccessError("DUPLICATE_ACTION", `Action ${name} is already defined.`);
    }

    this.#actions.set(name, { name, ...options });
    return this;
  }

  defineMany(actions: Record<string, ActionOptions>): this {
    for (const [name, options] of Object.entries(actions)) this.define(name, options);
    return this;
  }

  has(name: string): boolean {
    return this.#actions.has(name);
  }

  get(name: string): ActionDefinition | undefined {
    return this.#actions.get(name);
  }

  names(): string[] {
    return [...this.#actions.keys()];
  }

  all(): ActionDefinition[] {
    return [...this.#actions.values()];
  }

  clear(): void {
    this.#actions.clear();
  }
}
