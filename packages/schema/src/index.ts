// @kerpa/schema
//
// One canonical SQLite schema model plus the ways to obtain it, each a subclass
// of `SchemaReader`: `DdlReader` parses migrations, `DatabaseReader` and
// `SqliteFileReader` introspect a live database, `JsonReader` reads the
// committed JSON.
//
// Everything is JSON-serialisable and deterministic. A fingerprint over the
// canonical form lets generated files state which schema produced them.

export { Affinity } from "./Affinity";
export { DatabaseReader } from "./DatabaseReader";
export { DdlReader } from "./DdlReader";
export { JsonReader } from "./JsonReader";
export {
  RelationGraph,
  type RelationEdge,
  type RelationStep,
} from "./RelationGraph";
export {
  SchemaDiffer,
  type DifferenceKind,
  type SchemaDifference,
} from "./SchemaDiffer";
export { SchemaFingerprint } from "./SchemaFingerprint";
export { SchemaNormalizer } from "./SchemaNormalizer";
export { SchemaReader } from "./SchemaReader";
export type { SchemaSource } from "./SchemaSource";
export { SqliteDatabase } from "./SqliteDatabase";
export { SqliteFileReader } from "./SqliteFileReader";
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
} from "./types";
