# `@kerpa/access`

A closed action catalog, additive role grants, amount-based approval thresholds
and route/view guards over one decision function.

Roles, actions and approval amounts are application data. The package supplies
the structure that keeps them consistent and fail-closed; it contains no
business vocabulary.

## Catalog, grants, approvals

```ts
import { AccessPolicy, ActionCatalog, ApprovalPolicy, RoleGrants } from "@kerpa/access";

const actions = new ActionCatalog().defineMany({
  "orders.read": { group: "orders" },
  "orders.refund": { group: "orders", label: "Refund" },
  "orders.void": { group: "orders" },
});

const grants = new RoleGrants()
  .grant("cashier", ["orders.read"])
  .grant("manager", ["orders.read", "orders.refund"])
  .grant("owner", ["*"]);

const approvals = new ApprovalPolicy().set("orders.refund", 1_000);

const access = new AccessPolicy(actions, grants, approvals);
```

`new AccessPolicy` fails when a grant or threshold names an action the catalog
does not define. An unknown action is denied before any grant is consulted, so a
typo in a route fails closed.

`"*"` is the only wildcard, and it works at both levels: a role may grant every
action, or a session `permissions` array may contain `"*"`. Nothing is implicit.

## Decide and check

```ts
const principal = {
  roles: ["manager"],
  permissions: ["reports.export"], // direct grants, additive
};

access.can(principal, "orders.refund"); // true
access.decide(principal, "orders.refund", 1500);

const decision = access.decide(principal, "orders.refund", 1_500);
decision.allowed; // true
decision.requiresApproval; // true, amount is at or above 1_000

access.assert(principal, "orders.void"); // throws AccessDenied
```

`decide()` returns an inspectable `AccessDecision`
(`allowed`, `reason`, `action`, `requiresApproval`). `can()` is the convenience
boolean. `assert()` throws `AccessDenied` with the same decision attached.

A `SessionData` from `@kerpa/session` satisfies `Principal` structurally, so the
current session can be passed straight to `can`, `decide` or a guard.

An approval threshold answers "would this need a second pair of eyes", not "who
approves". The workflow that owns approvals decides the second question.

## Route and view guards

```ts
import { RouteGuard, ViewGuard } from "@kerpa/access";

const routes = new RouteGuard(access);
const views = new ViewGuard(access);

routes.check(principal, { action: "orders.read" });
routes.check(principal, { public: true });

views.check(principal, { action: "orders.refund" });
views.check(principal, { roles: ["manager"] });
```

A guard returns a decision instead of throwing, so a router can redirect and a
view can render a locked state from the same vocabulary. `assert()` is available
on both. Role requirements are checked before the action; a public route skips
the session check.

## Classes

| Class                                  | Responsibility                                      |
| :------------------------------------- | :-------------------------------------------------- |
| `ActionCatalog`                        | The closed set of recognized actions.               |
| `RoleGrants`                           | Additive role -> action grants.                     |
| `ApprovalPolicy` / `ApprovalThreshold` | Amount rules by action.                             |
| `AccessPolicy`                         | The single `can()` / `decide()` / `assert()` point. |
| `AccessGuard`                          | Shared route/view requirement check.                |
| `RouteGuard`                           | Adds `public`.                                      |
| `ViewGuard`                            | Guard for a rendered view.                          |
| `AccessDenied`                         | Thrown denial with its decision.                    |
| `AccessError`                          | Configuration failure with a stable code.           |

Types: `Principal`, `AccessDecision`, `DecisionReason`, `ActionDefinition`,
`ActionOptions`, `GuardRequirement`, `RouteRequirement`, `ViewRequirement`.

## Runtime

The package has no runtime dependency and never imports `node:*`. It is safe on
the server, in the browser and in a worker.
