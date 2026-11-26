// Canonical ordering and fingerprints.
//
// Two schemas that describe the same database must serialise identically, even
// if migrations listed tables or constraints in a different order. Columns keep
// their declared order because `SELECT *` and positional inserts care about it.

import type { Schema, SchemaBody, TableSchema } from "./types";

function normaliseTable(table: TableSchema): TableSchema {
  return {
    name: table.name,
    columns: table.columns.map((column) => ({
      name: column.name,
      type: column.type,
      affinity: column.affinity,
      nullable: column.nullable,
      primaryKey: column.primaryKey,
      default: column.default,
      autoIncrement: column.autoIncrement,
    })),
    primaryKey: [...table.primaryKey],
    foreignKeys: [...table.foreignKeys]
      .map((foreignKey) => ({
        columns: [...foreignKey.columns],
        table: foreignKey.table,
        toColumns: [...foreignKey.toColumns],
        onDelete: foreignKey.onDelete,
        onUpdate: foreignKey.onUpdate,
        deferred: foreignKey.deferred,
      }))
      .sort(compareForeignKey),
    uniques: table.uniques.map((unique) => [...unique]).sort(compareColumns),
    indexes: [...table.indexes]
      .map((index) => ({
        name: index.name,
        columns: [...index.columns],
        unique: index.unique,
        partial: index.partial,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    strict: table.strict,
    withoutRowid: table.withoutRowid,
  };
}

function compareColumns(a: string[], b: string[]): number {
  return a.join("\u0000").localeCompare(b.join("\u0000"));
}

function compareForeignKey(
  a: TableSchema["foreignKeys"][number],
  b: TableSchema["foreignKeys"][number],
): number {
  return (
    compareColumns(a.columns, b.columns) ||
    a.table.localeCompare(b.table) ||
    compareColumns(a.toColumns, b.toColumns)
  );
}

export function normaliseSchema(body: SchemaBody): SchemaBody {
  return {
    tables: body.tables
      .map(normaliseTable)
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function canonicalJson(body: SchemaBody): string {
  return JSON.stringify(normaliseSchema(body), null, 2);
}

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

function fnv1a64(input: string): string {
  let hash = FNV_OFFSET;
  for (const byte of new TextEncoder().encode(input)) {
    hash ^= BigInt(byte);
    hash = (hash * FNV_PRIME) & MASK_64;
  }
  return hash.toString(16).padStart(16, "0");
}

/** A stable, non-cryptographic fingerprint of the canonical schema. */
export function fingerprintSchema(body: SchemaBody): string {
  return `fnv1a64:${fnv1a64(canonicalJson(body))}`;
}

/** Normalises and stamps a schema body. */
export function finalizeSchema(body: SchemaBody): Schema {
  const normalised = normaliseSchema(body);
  return {
    tables: normalised.tables,
    fingerprint: fingerprintSchema(normalised),
  };
}

/** The committed JSON form: canonical tables plus the fingerprint that produced them. */
export function schemaJson(body: SchemaBody): string {
  const normalised = normaliseSchema(body);
  return `${JSON.stringify(
    { tables: normalised.tables, fingerprint: fingerprintSchema(normalised) },
    null,
    2,
  )}\n`;
}
