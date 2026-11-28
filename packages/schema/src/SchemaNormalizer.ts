// Canonical ordering.
//
// Two schemas that describe the same database must serialise identically, even
// if migrations listed tables or constraints in a different order. Columns keep
// their declared order because `SELECT *` and positional inserts care about it.

import type { SchemaBody, TableSchema } from "./types.js";

type ForeignKey = TableSchema["foreignKeys"][number];

export class SchemaNormalizer {
  static normalise(body: SchemaBody): SchemaBody {
    return {
      tables: body.tables
        .map((table) => SchemaNormalizer.table(table))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  private static table(table: TableSchema): TableSchema {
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
        generated: column.generated
          ? { expression: column.generated.expression, stored: column.generated.stored }
          : null,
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
        .sort((a, b) => SchemaNormalizer.compareForeignKey(a, b)),
      uniques: table.uniques
        .map((unique) => [...unique])
        .sort((a, b) => SchemaNormalizer.compareColumns(a, b)),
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

  private static compareColumns(a: string[], b: string[]): number {
    return a.join("\u0000").localeCompare(b.join("\u0000"));
  }

  private static compareForeignKey(a: ForeignKey, b: ForeignKey): number {
    return (
      SchemaNormalizer.compareColumns(a.columns, b.columns) ||
      a.table.localeCompare(b.table) ||
      SchemaNormalizer.compareColumns(a.toColumns, b.toColumns)
    );
  }
}
