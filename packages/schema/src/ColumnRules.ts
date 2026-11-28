import type { ColumnSchema, TableSchema } from "./types.js";

type NullabilityContext = Pick<TableSchema, "primaryKey" | "strict" | "withoutRowid">;

export function isRowidPrimaryKey(table: NullabilityContext, column: ColumnSchema): boolean {
  return (
    !table.withoutRowid &&
    table.primaryKey.length === 1 &&
    table.primaryKey[0] === column.name &&
    column.type.trim().toUpperCase() === "INTEGER"
  );
}

export function isNullable(
  table: NullabilityContext,
  column: ColumnSchema,
  explicitlyNotNull: boolean,
): boolean {
  if (explicitlyNotNull) return false;
  if (!column.primaryKey) return true;
  return !table.strict && !table.withoutRowid && !isRowidPrimaryKey(table, column);
}
