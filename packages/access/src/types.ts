// Plain data for authorization.
//
// The catalog describes what can be done; grants describe who may do it; a
// decision is the answer. None of those shapes names a Mocho role, action or
// approval rule. The application supplies all three.

/** The actors and direct permissions carried by a session. */
export interface Principal {
  readonly roles: readonly string[];
  readonly permissions?: readonly string[];
}

export interface ActionOptions {
  readonly label?: string;
  readonly group?: string;
  readonly description?: string;
}

export interface ActionDefinition extends ActionOptions {
  readonly name: string;
}

/** The common part of a route or view requirement. */
export interface GuardRequirement {
  /** The action that must be allowed. Omit for "signed in is enough". */
  readonly action?: string;
  /** Any one of these roles grants access before the action is checked. */
  readonly roles?: readonly string[];
}

export interface RouteRequirement extends GuardRequirement {
  /** A public route skips both the session and the action. */
  readonly public?: boolean;
}

export type ViewRequirement = GuardRequirement;

export type DecisionReason =
  | "allowed"
  | "public"
  | "signed-out"
  | "missing-role"
  | "missing-action"
  | "unknown-action";

/** The answer a guard returns instead of throwing. */
export interface AccessDecision {
  readonly allowed: boolean;
  readonly reason: DecisionReason;
  readonly action?: string;
  readonly requiresApproval: boolean;
}
