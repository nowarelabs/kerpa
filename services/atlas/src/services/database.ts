// The database the Worker talks to.
//
// `@kerpa/backend` owns the SQL-over-HTTP driver, the JSON-aware binding and
// the error boundary. Atlas supplies only the binding name and the problem
// catalog, so the same generated services run against SQLite locally and
// against any host that serves the same three verbs.

import { createHttpDatabase, Guard, ProblemFactory, type HttpSqlService } from "@kerpa/backend";

export function databaseFor(env: Env) {
  return createHttpDatabase(env.ATLAS_DB as unknown as HttpSqlService, Guard.standard, {
    name: "atlas-db",
    problems: ProblemFactory.standard,
  });
}
