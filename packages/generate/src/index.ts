// @kerpa/generate
//
// Deterministic emitters for the files a Kerpa backend would otherwise
// hand-maintain: the canonical schema module, table metadata and row types,
// seven CRUD services per table, transport-neutral RPC adapters, the registry,
// the API facade, the typed client and the relation graph.
//
// Every behaviour is a class, one per file. Generated files are committed:
// `GeneratedWriter` writes them, `check` proves they are fresh, and the header
// states the schema fingerprint they came from.

export { ApiEmitter } from "./ApiEmitter.js";
export { AppApiIndexEmitter } from "./AppApiIndexEmitter.js";
export { AppEnvEmitter } from "./AppEnvEmitter.js";
export { AppClientEmitter } from "./AppClientEmitter.js";
export { AppClientIndexEmitter } from "./AppClientIndexEmitter.js";
export { AppPolicyEmitter } from "./AppPolicyEmitter.js";
export { AppRouterEmitter } from "./AppRouterEmitter.js";
export { AppShape } from "./AppShape.js";
export { AppStoreEmitter } from "./AppStoreEmitter.js";
export { AppUiEmitter } from "./AppUiEmitter.js";
export { DurableApiEmitter } from "./DurableApiEmitter.js";
export { DurableObjectEmitter } from "./DurableObjectEmitter.js";
export { DurableWorkerEmitter } from "./DurableWorkerEmitter.js";
export { LocalApiEmitter } from "./LocalApiEmitter.js";
export { LocalSqliteEmitter } from "./LocalSqliteEmitter.js";
export { LocalWorkerEmitter } from "./LocalWorkerEmitter.js";
export { MigrationEmitter } from "./MigrationEmitter.js";
export { ApiIndexEmitter } from "./ApiIndexEmitter.js";
export { Banner } from "./Banner.js";
export { capabilityEntries } from "./CapabilityEntries.js";
export { CapabilityRpcEmitter } from "./CapabilityRpcEmitter.js";
export { CapabilityUseCasesEmitter } from "./CapabilityUseCasesEmitter.js";
export { CellEmitter } from "./CellEmitter.js";
export { ClientEmitter } from "./ClientEmitter.js";
export { ClientIndexEmitter } from "./ClientIndexEmitter.js";
export { ConfigResolver } from "./ConfigResolver.js";
export { DatasetEmitter } from "./DatasetEmitter.js";
export {
  defineCapabilities,
  defineCapability,
  type CapabilityMethodSpec,
  type CapabilityModule,
  type CapabilityResult,
  type CapabilitySpec,
} from "./DefineCapability.js";
export { DefaultInference } from "./DefaultInference.js";
export { DeploymentEmitter } from "./DeploymentEmitter.js";
export { Emitter } from "./Emitter.js";
export { GenerateError } from "./GenerateError.js";
export { GeneratedWriter } from "./GeneratedWriter.js";
export { I18nEmitter } from "./I18nEmitter.js";
export { MutationEmitter } from "./MutationEmitter.js";
export { Naming } from "./Naming.js";
export { NormaliserInference } from "./NormaliserInference.js";
export { NormalisersEmitter } from "./NormalisersEmitter.js";
export { OpsScreenEmitter } from "./OpsScreenEmitter.js";
export { Paths } from "./Paths.js";
export { PlannerEmitter } from "./PlannerEmitter.js";
export { PwaEmitter } from "./PwaEmitter.js";
export { QueryPolicyEmitter } from "./QueryPolicyEmitter.js";
export { QueryRpcEmitter } from "./QueryRpcEmitter.js";
export { QueryUseCasesEmitter } from "./QueryUseCasesEmitter.js";
export { ProjectBuilder } from "./ProjectBuilder.js";
export { RegistryEmitter } from "./RegistryEmitter.js";
export { RegistryIndexEmitter } from "./RegistryIndexEmitter.js";
export { RelationsEmitter } from "./RelationsEmitter.js";
export { RouterEmitter } from "./RouterEmitter.js";
export { RpcEmitter } from "./RpcEmitter.js";
export { ScreenEmitter } from "./ScreenEmitter.js";
export { SchemaEmitter } from "./SchemaEmitter.js";
export { ServerEmitter } from "./ServerEmitter.js";
export { ServiceEmitter } from "./ServiceEmitter.js";
export { SyncEmitter } from "./SyncEmitter.js";
export { TableEmitter } from "./TableEmitter.js";
export { TableOperations, type OperationFile, type TableOperation } from "./TableOperations.js";
export { TableShape } from "./TableShape.js";
export { TestEmitter } from "./TestEmitter.js";
export { UseCaseEmitter } from "./UseCaseEmitter.js";
export { ValidationEmitter } from "./ValidationEmitter.js";
export type {
  ApplyOptions,
  ApplyResult,
  CapabilityDescriptor,
  CapabilityMethod,
  CapabilityTypeRef,
  DatasetDescriptor,
  DatasetSourceConfig,
  DeploymentConfig,
  FileReport,
  FileStatus,
  GenerateConfig,
  GeneratedFile,
  GeneratedStrategy,
  I18nConfig,
  OpsScreen,
  OpsScreenConfig,
  ProjectLayout,
  PwaConfig,
  QueryDescriptor,
  ResolvedConfig,
  ScopeConfig,
  ScreenDescriptor,
  SyncDescriptor,
  TestConfig,
  ValidationRule,
  WorkerConfig,
  WorkerRouteConfig,
  RuntimeTarget,
  SeedConfig,
  ToggleConfig,
  EntityDescriptor,
  CollectionDescriptor,
  ReadDescriptor,
  OperationDescriptor,
  PresenceDescriptor,
  StagingDescriptor,
  StoreDescriptor,
  UiElementDescriptor,
  UiConfig,
  AppDescriptor,
  ColumnCodec,
  LocalSqliteDescriptor,
} from "./types.js";
