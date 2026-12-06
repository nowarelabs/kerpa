// What planners produce and accept.

import type { NormaliserRegistry } from "./NormaliserRegistry.js";
import type { SqlValue } from "./SqlTypes.js";

export interface Plan {
  sql: string;
  args: SqlValue[];
}

export interface QueryPlans {
  countSql: string;
  countArgs: SqlValue[];
  selectSql: string;
  selectArgs: SqlValue[];
  limit: number;
  offset: number;
}

export interface PlannerOptions {
  /** Tag implementations. Defaults to the built-in registry. */
  normalisers?: NormaliserRegistry;
  /**
   * Tables whose writes belong to a use case rather than generic CRUD.
   * Reads stay available; the named operations return FORBIDDEN.
   */
  blockedWrites?: Record<string, readonly string[]>;
  /**
   * When true, a table with `scope` refuses every read and write that has no
   * scope. Defaults to false so an existing single-tenant app keeps working.
   */
  requireScope?: boolean;
  defaultLimit?: number;
  maxLimit?: number;
  /** Fresh id for a `ulid` default. */
  id?: () => string;
  /** Clock for a `now` default, in epoch milliseconds. */
  now?: () => number;
}
