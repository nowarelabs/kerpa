// The single authorization decision point.
//
// `can()` is the convenience answer; `decide()` is the inspectable one used by
// guards and diagnostics. Direct session permissions and role grants are
// additive, and an unknown action is denied before any grant is consulted.

import { AccessDenied } from "./AccessDenied.js";
import type { ActionCatalog } from "./ActionCatalog.js";
import type { ApprovalPolicy } from "./ApprovalPolicy.js";
import type { RoleGrants } from "./RoleGrants.js";
import type { AccessDecision, Principal } from "./types.js";

export class AccessPolicy {
  readonly actions: ActionCatalog;
  readonly grants: RoleGrants;
  readonly approvals: ApprovalPolicy;

  constructor(actions: ActionCatalog, grants: RoleGrants, approvals: ApprovalPolicy) {
    this.actions = actions;
    this.grants = grants;
    this.approvals = approvals;
    grants.assertKnown(actions);
    approvals.assertKnown(actions);
  }

  can(principal: Principal | null | undefined, action: string): boolean {
    return this.decide(principal, action).allowed;
  }

  decide(
    principal: Principal | null | undefined,
    action: string,
    amount?: number,
  ): AccessDecision {
    if (!this.actions.has(action)) {
      return this.deny("unknown-action", action);
    }
    if (principal === null || principal === undefined) {
      return this.deny("signed-out", action);
    }

    const permissions = principal.permissions ?? [];
    const roleActions = this.grants.actionsFor(principal.roles);
    const allowed =
      permissions.includes("*") ||
      permissions.includes(action) ||
      roleActions.includes("*") ||
      roleActions.includes(action);

    if (!allowed) return this.deny("missing-action", action);

    return {
      allowed: true,
      reason: "allowed",
      action,
      requiresApproval: this.approvals.requiresApproval(action, amount),
    };
  }

  /** Throw `AccessDenied` when the decision is not allowed. */
  assert(principal: Principal | null | undefined, action: string, amount?: number): void {
    const decision = this.decide(principal, action, amount);
    if (!decision.allowed) throw new AccessDenied(decision);
  }

  requiresApproval(action: string, amount?: number): boolean {
    return this.approvals.requiresApproval(action, amount);
  }

  private deny(
    reason: AccessDecision["reason"],
    action: string,
  ): AccessDecision {
    return { allowed: false, reason, action, requiresApproval: false };
  }
}
