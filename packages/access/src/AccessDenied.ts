/** A denied decision, for code that prefers an exception to a Result. */
import type { AccessDecision } from "./types.js";

export class AccessDenied extends Error {
  readonly decision: AccessDecision;

  constructor(decision: AccessDecision) {
    super(
      decision.action === undefined
        ? `Access denied: ${decision.reason}.`
        : `Access denied for ${decision.action}: ${decision.reason}.`,
    );
    this.name = "AccessDenied";
    this.decision = decision;
  }
}
