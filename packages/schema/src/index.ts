// @kerpa/schema
//
// One canonical SQLite schema model plus the ways to obtain it, each a subclass
// of `SchemaReader`: `DdlReader` parses migrations, `DatabaseReader` and
// `SqliteFileReader` introspect a live database, `JsonReader` reads the
// committed JSON.
//
// Everything is JSON-serialisable and deterministic. A fingerprint over the
// canonical form lets generated files state which schema produced them.

export { Affinity } from "./Affinity.js";
export { isNullable, isRowidPrimaryKey } from "./ColumnRules.js";
export { DatabaseReader } from "./DatabaseReader.js";
export { DdlReader } from "./DdlReader.js";
export { JsonReader } from "./JsonReader.js";
export { RelationGraph, type RelationEdge, type RelationStep } from "./RelationGraph.js";
export { SchemaDiffer, type DifferenceKind, type SchemaDifference } from "./SchemaDiffer.js";
export { SchemaFingerprint } from "./SchemaFingerprint.js";
export {
  SchemaMigration,
  type MigrationPlan,
  type MigrationStep,
} from "./SchemaMigration.js";
export { SchemaNormalizer } from "./SchemaNormalizer.js";
export { SchemaReader } from "./SchemaReader.js";
export { schemaDdl } from "./SchemaDdl.js";
export type { SchemaSource } from "./SchemaSource.js";
export { readSqlFiles, type ReadSqlFilesOptions, type SqlFile } from "./SqlFiles.js";
export { SqliteDatabase } from "./SqliteDatabase.js";
export { SqliteFileReader } from "./SqliteFileReader.js";
export {
  SchemaError,
  SchemaLookup,
  type ColumnSchema,
  type ForeignKeySchema,
  type IndexSchema,
  type Schema,
  type SchemaBody,
  type SqlAffinity,
  type TableSchema,
  type ViewSchema,
} from "./types.js";
