// @kerpa/database
//
// The SQL-over-HTTP driver now lives in `@kerpa/backend` so a project has one
// backend kernel. This package keeps the Cap'n Web seam for a generated table
// service and re-exports the driver under its published names.

export {
  bindQuery,
  createHttpDatabase,
  firstRow,
  HttpSqlClient,
  HttpSqlEndpoint,
  HttpSqlStatement,
  serialiseSqlParam,
  SqlDatabase,
  type BoundStatement,
  type DbService,
  type HttpSqlEndpointOptions,
  type HttpSqlService,
  type JsonSqlValue,
  type ProblemSource,
} from "@kerpa/backend";

export { ServiceTarget } from "./ServiceTarget.js";
