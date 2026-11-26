// @kerpa/generate
//
// Deterministic emitters for the files a Kerpa backend would otherwise
// hand-maintain: the canonical schema module, table metadata and row types,
// seven CRUD services per table, transport-neutral RPC adapters, the registry,
// the API facade and the relation graph.
//
// Generated files are committed. `applyGenerated` writes them, `check` proves
// they are fresh, and the header states the schema fingerprint they came from.

export {
  DEFAULT_LAYOUT,
  GenerateError,
  apiGetter,
  includedTables,
  inferDefault,
  inferNormaliser,
  resolveConfig,
  type GeneratedStrategy,
  type GenerateConfig,
  type ProjectLayout,
  type ResolvedConfig,
} from "./config.js";
export { camel, pascal, quoteKey, snake } from "./naming.js";
export { directoryOf, joinPath, relativeSpecifier } from "./paths.js";
export { columnType, primaryKeyUnion, shapeTable, type TableShape } from "./table.js";
export type { GeneratedFile } from "./types.js";
export {
  emitApiFile,
  emitApiIndexFile,
  emitCellFile,
  emitNormalisersFile,
  emitPlannerFile,
  emitRegistryFile,
  emitRegistryIndexFile,
  emitRelationsFile,
  emitRpcFile,
  emitSchemaFile,
  emitServiceFiles,
  emitTableFile,
  emitUseCaseFiles,
  tableOperations,
} from "./emit.js";
export {
  buildCell,
  buildProject,
  buildTable,
  buildUseCase,
  generatedTableNames,
  verticalFiles,
} from "./project.js";
export {
  applyGenerated,
  formatReports,
  type ApplyOptions,
  type ApplyResult,
  type FileReport,
  type FileStatus,
} from "./apply.js";
