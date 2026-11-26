// @kerpa/access
//
// A closed action catalog, additive role grants, amount-based approval
// thresholds and route/view guards over one decision function.
//
// Every behaviour is a class, one per file. Roles, actions and approval amounts
// are application data; this package only supplies the structure that keeps
// them consistent and fail-closed.

export { AccessDenied } from "./AccessDenied.js";
export { AccessError } from "./AccessError.js";
export { AccessGuard } from "./AccessGuard.js";
export { AccessPolicy } from "./AccessPolicy.js";
export { ActionCatalog } from "./ActionCatalog.js";
export { ApprovalPolicy } from "./ApprovalPolicy.js";
export { ApprovalThreshold } from "./ApprovalThreshold.js";
export { RoleGrants } from "./RoleGrants.js";
export { RouteGuard } from "./RouteGuard.js";
export { ViewGuard } from "./ViewGuard.js";
export type {
  AccessDecision,
  ActionDefinition,
  ActionOptions,
  DecisionReason,
  GuardRequirement,
  Principal,
  RouteRequirement,
  ViewRequirement,
} from "./types.js";
