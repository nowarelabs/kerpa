// A guard for a navigable route.
//
// A public route skips the session check. Everything else is the shared
// requirement check, so a route and a view cannot disagree about `can()`.

import { AccessGuard } from "./AccessGuard.js";
import type { AccessDecision, Principal, RouteRequirement } from "./types.js";

export class RouteGuard extends AccessGuard<RouteRequirement> {
  check(principal: Principal | null | undefined, requirement: RouteRequirement): AccessDecision {
    if (requirement.public === true) return this.allow("public");
    return super.check(principal, requirement);
  }
}
