// @kerpa/backend
//
// The backend kernel shared by generated Kerpa services. It contains no
// application policy and imports no platform module.

export { DefaultProblems, type DefaultProblemCode } from "./DefaultProblems.js";
export { ErrorMapper } from "./ErrorMapper.js";
export { Guard } from "./Guard.js";
export { Guarded } from "./Guarded.js";
export { HttpResponses } from "./HttpResponses.js";
export { ProblemFactory } from "./ProblemFactory.js";
export { Results } from "./Results.js";
export type {
  ProblemCatalog,
  ProblemDefinition,
  ProblemDetails,
  ProblemFieldError,
  ProblemInit,
  ProblemSink,
  Result,
} from "./types.js";

export { BaseExecutor } from "./BaseExecutor.js";
export { D1SqlClient, type D1DatabaseLike, type D1SqlClientOptions } from "./D1SqlClient.js";
export { Database } from "./Database.js";
export { QueryBinder } from "./SqlQuery.js";
export type { Cardinality, Materialize, SqlQuery } from "./SqlQuery.js";
export { RowDecoder } from "./RowDecoder.js";
export { SqlIdentifier } from "./SqlIdentifier.js";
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
} from "./SqlTypes.js";

export { Ulid } from "./Ulid.js";
export { Normalisers } from "./Normalisers.js";
export { NormaliserRegistry, type Normaliser } from "./NormaliserRegistry.js";

export type { ColumnCodec, GeneratedValue, Page, QueryInput, TableMeta } from "./table.js";
export { TableCodecs } from "./TableCodecs.js";
export type { Plan, PlannerOptions, QueryPlans } from "./plans.js";
export { GeneratedDefaults } from "./GeneratedDefaults.js";
export { PageWindow } from "./PageWindow.js";
export { PlanStage } from "./PlanStage.js";
export { Planner } from "./Planner.js";
export { QueryPlanner } from "./QueryPlanner.js";
export { RpcInput } from "./RpcInput.js";
export { TableInput } from "./TableInput.js";
export { TableNormaliser } from "./TableNormaliser.js";
export { WriteGate } from "./WriteGate.js";

export { CellBase, type CellContext } from "./CellBase.js";
export { TableService } from "./TableService.js";
export { UseCase } from "./UseCase.js";
export {
  AuthenticatedMutation,
  MutationUseCase,
  type MutationActor,
  type MutationContext,
} from "./Mutation.js";
export { Scopes, type Scope, type ScopeClause } from "./Scope.js";
export {
  Validation,
  type FieldKind,
  type FieldRule,
  type FieldRules,
  type ValidationOptions,
} from "./Validation.js";
export {
  DatasetLoader,
  type DatasetDefinition,
  type DatasetDocument,
  type DatasetSource,
} from "./Dataset.js";
export {
  ConsoleLogger,
  MemoryAudit,
  MemoryLogger,
  MemoryMetrics,
  Observed,
  type AuditEvent,
  type AuditSink,
  type Logger,
  type LogLevel,
  type LogRecord,
  type MetricPoint,
  type Metrics,
} from "./Observability.js";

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
export {
  SqlStorageClient,
  databaseFor,
  migrate,
  migrateAll,
  splitSqlStatements,
  type DurableObjectStateLike,
  type DurableObjectStorageLike,
  type SqlStorageCursorLike,
  type SqlStorageLike,
} from "./SqlStorageClient.js";
export { Workspace } from "./Workspace.js";
export { EntityStore, type EntityStoreOptions, type EntityPolicyContext } from "./EntityStore.js";
export { CollectionStore, type CollectionStoreOptions, type IndexPage } from "./CollectionStore.js";
export { PresenceStore, type PresenceState } from "./PresenceStore.js";
export {
  StagingStore,
  type StagingCounts,
  type StagingEntry,
  type StagingPage,
} from "./StagingStore.js";
