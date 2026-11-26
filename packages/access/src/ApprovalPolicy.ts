// Amount thresholds by action.
//
// The policy answers "would this need a second pair of eyes", not "who
// approves". That second question belongs to the workflow that owns approvals.

import { AccessError } from "./AccessError.js";
import { ApprovalThreshold } from "./ApprovalThreshold.js";

export class ApprovalPolicy {
  readonly #thresholds = new Map<string, ApprovalThreshold>();

  set(action: string, amount: number): this {
    this.#thresholds.set(action, new ApprovalThreshold(action, amount));
    return this;
  }

  get(action: string): ApprovalThreshold | undefined {
    return this.#thresholds.get(action);
  }

  requiresApproval(action: string, amount?: number): boolean {
    return this.#thresholds.get(action)?.requires(amount) ?? false;
  }

  all(): ApprovalThreshold[] {
    return [...this.#thresholds.values()];
  }

  clear(): void {
    this.#thresholds.clear();
  }

  /** Fail when a threshold names an action the catalog does not define. */
  assertKnown(catalog: { has(action: string): boolean }): this {
    for (const action of this.#thresholds.keys()) {
      if (!catalog.has(action)) {
        throw new AccessError(
          "UNKNOWN_ACTION",
          `An approval threshold names ${action}, which is not in the action catalog.`,
        );
      }
    }
    return this;
  }
}
