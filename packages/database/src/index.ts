// @kerpa/database
//
// Transport pieces that sit between a Kerpa backend and a concrete database
// process. The kernel (`@kerpa/backend`) owns the `Database` class and the
// `SqlClient` contract; this package implements that contract for an HTTP SQL
// endpoint, adds JSON-aware parameter binding, and provides the Cap'n Web
// adapter generated services are returned through.

export {
  createHttpDatabase,
  HttpSqlClient,
  HttpSqlEndpoint,
  HttpSqlStatement,
  type DbService,
  type HttpSqlEndpointOptions,
  type HttpSqlService,
} from "./HttpSqlClient.js";

export {
  bindQuery,
  firstRow,
  serialiseSqlParam,
  type BoundStatement,
  type JsonSqlValue,
} from "./SqlParams.js";

export { SqlDatabase, type ProblemSource } from "./SqlDatabase.js";

export { ServiceTarget } from "./ServiceTarget.js";
