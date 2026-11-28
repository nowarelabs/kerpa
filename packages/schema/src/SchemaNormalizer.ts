// Canonical ordering.
//
// Two schemas that describe the same database must serialise identically, even
// if migrations listed tables or constraints in a different order. Columns keep
// their declared order because `SELECT *` and positional inserts care about it.

import { normaliseSql } from "./SqlNormalizer.js";
import type { SchemaBody, TableSchema } from "./types.js";

type ForeignKey = TableSchema["foreignKeys"][number];

export class SchemaNormalizer {
  static normalise(body: SchemaBody): SchemaBody {
    const views = body.views
      ?.map((view) => ({ name: view.name, sql: normaliseSql(view.sql).replace(/;\s*$/, "") }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      tables: body.tables
        .map((table) => SchemaNormalizer.table(table))
        .sort((a, b) => a.name.localeCompare(b.name)),
      ...(views && views.length > 0 ? { views } : {}),
    };
  }

  private static table(table: TableSchema): TableSchema {
    return {
      name: table.name,
      columns: table.columns.map((column) => ({
        name: column.name,
        type: column.type.trim().replace(/\s+/g, " ").toUpperCase(),
        affinity: column.affinity,
        nullable: column.nullable,
        primaryKey: column.primaryKey,
        default: column.default === null ? null : normaliseSql(column.default),
        autoIncrement: column.autoIncrement,
        generated: column.generated
          ? {
              expression: normaliseSql(column.generated.expression),
              stored: column.generated.stored,
            }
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
          ...(foreignKey.initiallyDeferred ? { initiallyDeferred: true } : {}),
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
          ...(index.sql !== undefined ? { sql: normaliseSql(index.sql).replace(/;\s*$/, "") } : {}),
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
