// Base for the application layer.
//
// A use case owns a capability that does not belong to a single table vertical:
// it joins tables, sequences writes, or runs a statement the generated
// verticals do not cover. It holds the `Database` and the policy decisions; it
// does not know which transport will call it. Every public method returns
// through `run`, so an unexpected throw becomes a problem, not a rejection.

import { Guarded } from "./Guarded.js";

export abstract class UseCase extends Guarded {}
