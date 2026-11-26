// @kerpa/backend
//
// The backend kernel shared by generated Kerpa services. It contains no
// application policy and imports no platform module.

export { DefaultProblems, type DefaultProblemCode } from "./DefaultProblems";
export { ErrorMapper } from "./ErrorMapper";
export { Guard } from "./Guard";
export { Guarded } from "./Guarded";
export { HttpResponses } from "./HttpResponses";
export { ProblemFactory } from "./ProblemFactory";
export { Results } from "./Results";
export type {
  ProblemCatalog,
  ProblemDefinition,
  ProblemDetails,
  ProblemFieldError,
  ProblemInit,
  ProblemSink,
  Result,
} from "./types";

export { BaseExecutor } from "./BaseExecutor";
export { Database } from "./Database";
export { RowDecoder } from "./RowDecoder";
export { SqlIdentifier } from "./SqlIdentifier";
export type {
  Client,
  Executor,
  InArgs,
  InStatement,
  InValue,
  ResultSet,
  Row,
  RowObject,
  RowValue,
  RunResult,
  SqlClient,
  SqlValue,
  Value,
} from "./SqlTypes";

export { Ulid } from "./Ulid";
export { Normalisers } from "./Normalisers";
export { NormaliserRegistry, type Normaliser } from "./NormaliserRegistry";

export type { GeneratedValue, Page, QueryInput, TableMeta } from "./table";
export type { Plan, PlannerOptions, QueryPlans } from "./plans";
export { GeneratedDefaults } from "./GeneratedDefaults";
export { PageWindow } from "./PageWindow";
export { PlanStage } from "./PlanStage";
export { Planner } from "./Planner";
export { QueryPlanner } from "./QueryPlanner";
export { RpcInput } from "./RpcInput";
export { TableInput } from "./TableInput";
export { TableNormaliser } from "./TableNormaliser";
export { WriteGate } from "./WriteGate";

export { CellBase, type CellContext } from "./CellBase";
export { TableService } from "./TableService";
export { UseCase } from "./UseCase";
