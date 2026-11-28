import { SchemaNormalizer } from "./SchemaNormalizer.js";
import type {
  ColumnSchema,
  ForeignKeySchema,
  IndexSchema,
  SchemaBody,
  TableSchema,
  ViewSchema,
} from "./types.js";

export type DifferenceKind =
  | "missing-table"
  | "extra-table"
  | "table"
  | "missing-column"
  | "extra-column"
  | "column"
  | "missing-foreign-key"
  | "extra-foreign-key"
  | "foreign-key"
  | "missing-unique"
  | "extra-unique"
  | "missing-index"
  | "extra-index"
  | "index"
  | "missing-view"
  | "extra-view"
  | "view";

export interface SchemaDifference {
  table: string;
  kind: DifferenceKind;
  detail: string;
}

export class SchemaDiffer {
  constructor(private readonly expected: SchemaBody) {}

  compare(actual: SchemaBody): SchemaDifference[] {
    const differences: SchemaDifference[] = [];
    const expected = SchemaNormalizer.normalise(this.expected);
    const normalisedActual = SchemaNormalizer.normalise(actual);
    const actualTables = new Map(normalisedActual.tables.map((table) => [table.name, table]));
    const expectedTables = new Map(expected.tables.map((table) => [table.name, table]));

    for (const table of expected.tables) {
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

    for (const table of normalisedActual.tables) {
      if (expectedTables.has(table.name)) continue;
      differences.push({
        table: table.name,
        kind: "extra-table",
        detail: `${table.name} is in the database but not in the committed schema.`,
      });
    }
    this.compareViews(expected.views ?? [], normalisedActual.views ?? [], differences);
    return differences;
  }

  private compareTable(
    expected: TableSchema,
    actual: TableSchema,
    differences: SchemaDifference[],
  ): void {
    if (expected.strict !== actual.strict || expected.withoutRowid !== actual.withoutRowid) {
      differences.push({
        table: expected.name,
        kind: "table",
        detail: `${expected.name} has different STRICT or WITHOUT ROWID options.`,
      });
    }
    if (!sameList(expected.primaryKey, actual.primaryKey)) {
      differences.push({
        table: expected.name,
        kind: "table",
        detail: `${expected.name} has a different primary-key column order.`,
      });
    }
    this.compareColumns(expected, actual, differences);
    this.compareForeignKeys(expected, actual, differences);
    this.compareUniques(expected, actual, differences);
    this.compareIndexes(expected, actual, differences);
  }

  private compareColumns(
    expected: TableSchema,
    actual: TableSchema,
    differences: SchemaDifference[],
  ): void {
    const liveColumns = new Map(actual.columns.map((column) => [column.name, column]));
    const expectedColumns = new Map(expected.columns.map((column) => [column.name, column]));

    for (const [index, column] of expected.columns.entries()) {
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
      if (actual.columns[index]?.name !== column.name) {
        differences.push({
          table: expected.name,
          kind: "column",
          detail: `${expected.name}.${column.name} has a different column position.`,
        });
      }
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

  private compareForeignKeys(
    expected: TableSchema,
    actual: TableSchema,
    differences: SchemaDifference[],
  ): void {
    const actualKeys = new Map(actual.foreignKeys.map((key) => [foreignKeyIdentity(key), key]));
    const expectedKeys = new Map(expected.foreignKeys.map((key) => [foreignKeyIdentity(key), key]));

    for (const [identity, key] of expectedKeys) {
      const live = actualKeys.get(identity);
      if (!live) {
        differences.push({
          table: expected.name,
          kind: "missing-foreign-key",
          detail: `${expected.name} is missing foreign key ${describeForeignKey(key)}.`,
        });
      } else if (!sameForeignKey(key, live)) {
        differences.push({
          table: expected.name,
          kind: "foreign-key",
          detail: `${expected.name} has different actions or deferral for ${describeForeignKey(key)}.`,
        });
      }
    }
    for (const [identity, key] of actualKeys) {
      if (expectedKeys.has(identity)) continue;
      differences.push({
        table: expected.name,
        kind: "extra-foreign-key",
        detail: `${expected.name} has extra foreign key ${describeForeignKey(key)}.`,
      });
    }
  }

  private compareUniques(
    expected: TableSchema,
    actual: TableSchema,
    differences: SchemaDifference[],
  ): void {
    const expectedKeys = new Set(expected.uniques.map(columnIdentity));
    const actualKeys = new Set(actual.uniques.map(columnIdentity));
    for (const columns of expectedKeys) {
      if (actualKeys.has(columns)) continue;
      differences.push({
        table: expected.name,
        kind: "missing-unique",
        detail: `${expected.name} is missing UNIQUE (${columns}).`,
      });
    }
    for (const columns of actualKeys) {
      if (expectedKeys.has(columns)) continue;
      differences.push({
        table: expected.name,
        kind: "extra-unique",
        detail: `${expected.name} has extra UNIQUE (${columns}).`,
      });
    }
  }

  private compareIndexes(
    expected: TableSchema,
    actual: TableSchema,
    differences: SchemaDifference[],
  ): void {
    const liveIndexes = new Map(actual.indexes.map((index) => [index.name, index]));
    const expectedIndexes = new Map(expected.indexes.map((index) => [index.name, index]));

    for (const index of expected.indexes) {
      const live = liveIndexes.get(index.name);
      if (!live) {
        differences.push({
          table: expected.name,
          kind: "missing-index",
          detail: `index ${index.name} on ${expected.name} is missing from the database.`,
        });
      } else if (!sameIndex(index, live)) {
        differences.push({
          table: expected.name,
          kind: "index",
          detail: `index ${index.name} on ${expected.name} has a different definition.`,
        });
      }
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

  private compareViews(
    expected: ViewSchema[],
    actual: ViewSchema[],
    differences: SchemaDifference[],
  ): void {
    const actualViews = new Map(actual.map((view) => [view.name, view]));
    const expectedViews = new Map(expected.map((view) => [view.name, view]));
    for (const view of expected) {
      const live = actualViews.get(view.name);
      if (!live) {
        differences.push({
          table: view.name,
          kind: "missing-view",
          detail: `view ${view.name} is missing from the database.`,
        });
      } else if (view.sql !== live.sql) {
        differences.push({
          table: view.name,
          kind: "view",
          detail: `view ${view.name} has a different definition.`,
        });
      }
    }
    for (const view of actual) {
      if (expectedViews.has(view.name)) continue;
      differences.push({
        table: view.name,
        kind: "extra-view",
        detail: `view ${view.name} is not in the committed schema.`,
      });
    }
  }

  private describeColumnDifference(expected: ColumnSchema, actual: ColumnSchema): string | null {
    const label = expected.name;
    if (expected.type !== actual.type || expected.affinity !== actual.affinity) {
      return `${label} has a different declared type or affinity in the database.`;
    }
    if (expected.nullable !== actual.nullable) {
      return `${label} is ${expected.nullable ? "nullable" : "NOT NULL"} in the committed schema but ${actual.nullable ? "nullable" : "NOT NULL"} in the database.`;
    }
    if (expected.primaryKey !== actual.primaryKey) {
      return `${label} is ${expected.primaryKey ? "" : "not "}part of the primary key in the committed schema.`;
    }
    if (expected.default !== actual.default) {
      return `${label} has default ${actual.default ?? "none"} in the database but ${expected.default ?? "none"} in the committed schema.`;
    }
    if (expected.autoIncrement !== actual.autoIncrement) {
      return `${label} has different AUTOINCREMENT behavior.`;
    }
    if (!sameGenerated(expected, actual)) {
      return `${label} has a different generated expression or storage mode.`;
    }
    return null;
  }
}

function sameList(expected: readonly string[], actual: readonly string[]): boolean {
  return (
    expected.length === actual.length && expected.every((value, index) => value === actual[index])
  );
}

function columnIdentity(columns: readonly string[]): string {
  return columns.join("\u0000");
}

function foreignKeyIdentity(key: ForeignKeySchema): string {
  return [columnIdentity(key.columns), key.table, columnIdentity(key.toColumns)].join("\u0001");
}

function sameForeignKey(expected: ForeignKeySchema, actual: ForeignKeySchema): boolean {
  return (
    expected.onDelete === actual.onDelete &&
    expected.onUpdate === actual.onUpdate &&
    expected.deferred === actual.deferred &&
    (expected.initiallyDeferred ?? false) === (actual.initiallyDeferred ?? false)
  );
}

function describeForeignKey(key: ForeignKeySchema): string {
  return `(${key.columns.join(", ")}) -> ${key.table}(${key.toColumns.join(", ")})`;
}

function sameIndex(expected: IndexSchema, actual: IndexSchema): boolean {
  return (
    expected.unique === actual.unique &&
    expected.partial === actual.partial &&
    sameList(expected.columns, actual.columns) &&
    (expected.sql === undefined || actual.sql === undefined || expected.sql === actual.sql)
  );
}

function sameGenerated(expected: ColumnSchema, actual: ColumnSchema): boolean {
  if (expected.generated === null || actual.generated === null) {
    return expected.generated === actual.generated;
  }
  return (
    expected.generated.expression === actual.generated.expression &&
    expected.generated.stored === actual.generated.stored
  );
}
