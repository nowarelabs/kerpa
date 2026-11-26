// The shared route/view guard.
//
// A guard turns a requirement into a decision without throwing, so a router can
// redirect and a view can render a locked state from the same answer. Role
// requirements are checked first; the action is then checked by the policy.

import { AccessDenied } from "./AccessDenied.js";
import type { AccessPolicy } from "./AccessPolicy.js";
import type { AccessDecision, GuardRequirement, Principal } from "./types.js";

export abstract class AccessGuard<TRequirement extends GuardRequirement> {
  readonly policy: AccessPolicy;

  constructor(policy: AccessPolicy) {
    this.policy = policy;
  }

  check(principal: Principal | null | undefined, requirement: TRequirement): AccessDecision {
    if (principal === null || principal === undefined) {
      return this.deny("signed-out");
    }

    if (
      requirement.roles !== undefined &&
      requirement.roles.length > 0 &&
      !requirement.roles.some((role) => principal.roles.includes(role))
    ) {
      return this.deny("missing-role", requirement.action);
    }

    if (requirement.action !== undefined) {
      return this.policy.decide(principal, requirement.action);
    }

    return { allowed: true, reason: "allowed", requiresApproval: false };
  }

  /** Throw `AccessDenied` when the requirement is not met. */
  assert(principal: Principal | null | undefined, requirement: TRequirement): void {
    const decision = this.check(principal, requirement);
    if (!decision.allowed) throw new AccessDenied(decision);
  }

  protected allow(reason: AccessDecision["reason"]): AccessDecision {
    return { allowed: true, reason, requiresApproval: false };
  }

  protected deny(reason: AccessDecision["reason"], action?: string): AccessDecision {
    return { allowed: false, reason, action, requiresApproval: false };
  }
}
