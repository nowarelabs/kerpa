// Which roles may perform which actions.
//
// Grants are additive. `"*"` is the only wildcard, and it works at either level:
// a role may grant every action, or `actionsFor` may return `"*"` for a role
// whose grant list contains it. Nothing is implicit.

import { AccessError } from "./AccessError.js";
import type { ActionCatalog } from "./ActionCatalog.js";

export class RoleGrants {
  readonly #grants = new Map<string, Set<string>>();

  grant(role: string, actions: string | readonly string[]): this {
    if (role === "") throw new AccessError("INVALID_ROLE", "A role name cannot be empty.");

    let granted = this.#grants.get(role);
    if (granted === undefined) {
      granted = new Set();
      this.#grants.set(role, granted);
    }

    for (const action of typeof actions === "string" ? [actions] : actions) {
      if (action === "") throw new AccessError("INVALID_ACTION", "An action name cannot be empty.");
      granted.add(action);
    }

    return this;
  }

  revoke(role: string, actions: string | readonly string[]): this {
    const granted = this.#grants.get(role);
    if (granted === undefined) return this;

    for (const action of typeof actions === "string" ? [actions] : actions) {
      granted.delete(action);
    }
    if (granted.size === 0) this.#grants.delete(role);

    return this;
  }

  has(role: string, action: string): boolean {
    const granted = this.#grants.get(role);
    if (granted === undefined) return false;
    return granted.has("*") || granted.has(action);
  }

  /** Every action any of the roles grants, wildcard included. */
  actionsFor(roles: readonly string[]): string[] {
    const actions = new Set<string>();
    for (const role of roles) {
      for (const action of this.#grants.get(role) ?? []) actions.add(action);
    }
    return [...actions];
  }

  rolesFor(action: string): string[] {
    const roles: string[] = [];
    for (const [role, actions] of this.#grants) {
      if (actions.has("*") || actions.has(action)) roles.push(role);
    }
    return roles;
  }

  all(): Record<string, string[]> {
    const result: Record<string, string[]> = {};
    for (const [role, actions] of this.#grants) result[role] = [...actions];
    return result;
  }

  /** Fail when a grant names an action the catalog does not define. */
  assertKnown(catalog: ActionCatalog): this {
    for (const [role, actions] of this.#grants) {
      for (const action of actions) {
        if (action !== "*" && !catalog.has(action)) {
          throw new AccessError(
            "UNKNOWN_ACTION",
            `Role ${role} grants ${action}, which is not in the action catalog.`,
          );
        }
      }
    }
    return this;
  }

  clear(): void {
    this.#grants.clear();
  }
}
