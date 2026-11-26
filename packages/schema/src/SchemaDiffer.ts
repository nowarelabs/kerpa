// Compares two canonical schemas.
//
// `kerpa db check` uses this to prove that a committed `schema.json`, the
// generated modules and the live database still describe the same tables. The
// diff is line-oriented so it reads well in a terminal and in CI logs.

import type { ColumnSchema, SchemaBody, TableSchema } from "./types.js";

export type DifferenceKind =
  | "missing-table"
  | "extra-table"
  | "missing-column"
  | "extra-column"
  | "column"
  | "missing-index"
  | "extra-index";

export interface SchemaDifference {
  table: string;
  kind: DifferenceKind;
  detail: string;
}

export class SchemaDiffer {
  /** `expected` is the committed schema. */
  constructor(private readonly expected: SchemaBody) {}

  /** Compares the committed schema with `actual` (the live database). */
  compare(actual: SchemaBody): SchemaDifference[] {
    const differences: SchemaDifference[] = [];
    const actualTables = new Map(actual.tables.map((table) => [table.name, table]));
    const expectedTables = new Map(this.expected.tables.map((table) => [table.name, table]));

    for (const table of this.expected.tables) {
      const live = actualTables.get(table.name);
      if (!live) {
        differences.push({
          table: table.name,
          kind: "missing-table",
          detail: `${table.name} is in the committed schema but not in the database.`,
        });
        continue;
      }
      this.compareTable(table, live, differences);
    }

    for (const table of actual.tables) {
      if (expectedTables.has(table.name)) continue;
      differences.push({
        table: table.name,
        kind: "extra-table",
        detail: `${table.name} is in the database but not in the committed schema.`,
      });
    }

    return differences;
  }

  private compareTable(
    expected: TableSchema,
    actual: TableSchema,
    differences: SchemaDifference[],
  ): void {
    this.compareColumns(expected, actual, differences);
    this.compareIndexes(expected, actual, differences);
  }

  private compareColumns(
    expected: TableSchema,
    actual: TableSchema,
    differences: SchemaDifference[],
  ): void {
    const liveColumns = new Map(actual.columns.map((column) => [column.name, column]));
    const expectedColumns = new Map(expected.columns.map((column) => [column.name, column]));

    for (const column of expected.columns) {
      const live = liveColumns.get(column.name);
      if (!live) {
        differences.push({
          table: expected.name,
          kind: "missing-column",
          detail: `${expected.name}.${column.name} is missing from the database.`,
        });
        continue;
      }
      const shape = this.describeColumnDifference(column, live);
      if (shape) differences.push({ table: expected.name, kind: "column", detail: shape });
    }

    for (const column of actual.columns) {
      if (expectedColumns.has(column.name)) continue;
      differences.push({
        table: expected.name,
        kind: "extra-column",
        detail: `${expected.name}.${column.name} exists in the database but is not generated.`,
      });
    }
  }

  private compareIndexes(
    expected: TableSchema,
    actual: TableSchema,
    differences: SchemaDifference[],
  ): void {
    const liveIndexes = new Set(actual.indexes.map((index) => index.name));
    const expectedIndexes = new Set(expected.indexes.map((index) => index.name));

    for (const index of expected.indexes) {
      if (liveIndexes.has(index.name)) continue;
      differences.push({
        table: expected.name,
        kind: "missing-index",
        detail: `index ${index.name} on ${expected.name} is missing from the database.`,
      });
    }
    for (const index of actual.indexes) {
      if (expectedIndexes.has(index.name)) continue;
      differences.push({
        table: expected.name,
        kind: "extra-index",
        detail: `index ${index.name} on ${expected.name} is not in the committed schema.`,
      });
    }
  }

  private describeColumnDifference(expected: ColumnSchema, actual: ColumnSchema): string | null {
    const label = expected.name;
    if (expected.affinity !== actual.affinity) {
      return `${label} has affinity ${actual.affinity} in the database but ${expected.affinity} in the committed schema.`;
    }
    if (expected.nullable !== actual.nullable) {
      return `${label} is ${expected.nullable ? "nullable" : "NOT NULL"} in the committed schema but ${actual.nullable ? "nullable" : "NOT NULL"} in the database.`;
    }
    if (expected.primaryKey !== actual.primaryKey) {
      return `${label} is ${expected.primaryKey ? "" : "not "}part of the primary key in the committed schema.`;
    }
    if (this.normaliseDefault(expected.default) !== this.normaliseDefault(actual.default)) {
      return `${label} has default ${actual.default ?? "none"} in the database but ${expected.default ?? "none"} in the committed schema.`;
    }
    return null;
  }

  private normaliseDefault(value: string | null): string {
    return (value ?? "").replaceAll(/\s+/g, " ").trim().toLowerCase();
  }
}
