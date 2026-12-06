// Migration planning from one canonical schema to another.
//
// SQLite cannot alter most column definitions in place. The planner therefore
// emits the safe operations (create table, add column, add/drop index, create
// view) and turns everything that needs a table rebuild into an explicit
// warning instead of pretending it is a one-line ALTER.

import { columnDdl, quoteIdentifier, schemaDdl } from "./SchemaDdl.js";
import type { ColumnSchema, SchemaBody, TableSchema, ViewSchema } from "./types.js";

export interface MigrationStep {
  sql: string;
  /** The step drops or rewrites data. Review before applying. */
  destructive: boolean;
  detail: string;
}

export interface MigrationPlan {
  steps: MigrationStep[];
  warnings: string[];
  /** A ready-to-review migration file. */
  sql: string;
}

export class SchemaMigration {
  static plan(current: SchemaBody, target: SchemaBody): MigrationPlan {
    const steps: MigrationStep[] = [];
    const warnings: string[] = [];

    const currentTables = new Map(current.tables.map((table) => [table.name, table]));
    const targetTables = new Map(target.tables.map((table) => [table.name, table]));

    for (const table of target.tables) {
      const live = currentTables.get(table.name);
      if (live === undefined) {
        for (const sql of schemaDdl({ tables: [table] })) {
          steps.push({ sql, destructive: false, detail: `Create ${table.name}.` });
        }
        continue;
      }
      this.table(table, live, steps, warnings);
    }

    for (const table of current.tables) {
      if (targetTables.has(table.name)) continue;
      steps.push({
        sql: `DROP TABLE ${quoteIdentifier(table.name)};`,
        destructive: true,
        detail: `Drop ${table.name}, which is no longer in the schema.`,
      });
    }

    this.views(current.views ?? [], target.views ?? [], steps, warnings);

    return { steps, warnings, sql: render(steps, warnings) };
  }

  private static table(
    target: TableSchema,
    current: TableSchema,
    steps: MigrationStep[],
    warnings: string[],
  ): void {
    const currentColumns = new Map(current.columns.map((column) => [column.name, column]));
    const targetColumns = new Map(target.columns.map((column) => [column.name, column]));

    for (const column of target.columns) {
      const live = currentColumns.get(column.name);
      if (live === undefined) {
        this.addColumn(target, column, steps, warnings);
        continue;
      }
      if (!sameColumn(column, live)) {
        warnings.push(
          `${target.name}.${column.name} changed type, nullability, default or expression; SQLite needs a table rebuild.`,
        );
      }
    }

    for (const column of current.columns) {
      if (targetColumns.has(column.name)) continue;
      if (target.primaryKey.includes(column.name)) {
        warnings.push(`${target.name}.${column.name} is a primary-key column; rebuild the table.`);
        continue;
      }
      steps.push({
        sql: `ALTER TABLE ${quoteIdentifier(target.name)} DROP COLUMN ${quoteIdentifier(column.name)};`,
        destructive: true,
        detail: `Drop ${target.name}.${column.name}.`,
      });
    }

    this.indexes(target, current, steps, warnings);
  }

  private static addColumn(
    table: TableSchema,
    column: ColumnSchema,
    steps: MigrationStep[],
    warnings: string[],
  ): void {
    if (column.primaryKey || column.generated !== null) {
      warnings.push(
        `${table.name}.${column.name} is a primary-key or generated column; rebuild the table.`,
      );
      return;
    }
    if (!column.nullable && column.default === null) {
      warnings.push(
        `${table.name}.${column.name} is NOT NULL without a default; SQLite cannot add it to a populated table.`,
      );
      steps.push({
        sql: `-- ALTER TABLE ${quoteIdentifier(table.name)} ADD COLUMN ${columnDdl(table, column)};`,
        destructive: false,
        detail: `Review the required column ${table.name}.${column.name}.`,
      });
      return;
    }
    steps.push({
      sql: `ALTER TABLE ${quoteIdentifier(table.name)} ADD COLUMN ${columnDdl(table, column)};`,
      destructive: false,
      detail: `Add ${table.name}.${column.name}.`,
    });
  }

  private static indexes(
    target: TableSchema,
    current: TableSchema,
    steps: MigrationStep[],
    warnings: string[],
  ): void {
    const currentIndexes = new Map(current.indexes.map((index) => [index.name, index]));
    const targetIndexes = new Map(target.indexes.map((index) => [index.name, index]));

    for (const index of target.indexes) {
      const live = currentIndexes.get(index.name);
      if (live !== undefined && sameIndex(index, live)) continue;
      if (live !== undefined) {
        steps.push({
          sql: `DROP INDEX ${quoteIdentifier(index.name)};`,
          destructive: false,
          detail: `Replace index ${index.name}.`,
        });
      }
      if (index.sql !== undefined) {
        steps.push({
          sql: index.sql.trim().replace(/;\s*$/, "") + ";",
          destructive: false,
          detail: `Create index ${index.name}.`,
        });
      } else if (index.partial || index.columns.length === 0) {
        warnings.push(`Index ${index.name} needs its original SQL; copy it from the schema.`);
      } else {
        steps.push({
          sql: `CREATE ${index.unique ? "UNIQUE " : ""}INDEX ${quoteIdentifier(index.name)} ON ${quoteIdentifier(target.name)} (${index.columns.map(quoteIdentifier).join(", ")});`,
          destructive: false,
          detail: `Create index ${index.name}.`,
        });
      }
    }

    for (const index of current.indexes) {
      if (targetIndexes.has(index.name)) continue;
      steps.push({
        sql: `DROP INDEX ${quoteIdentifier(index.name)};`,
        destructive: false,
        detail: `Drop index ${index.name}.`,
      });
    }
  }

  private static views(
    current: readonly ViewSchema[],
    target: readonly ViewSchema[],
    steps: MigrationStep[],
    warnings: string[],
  ): void {
    const currentViews = new Map(current.map((view) => [view.name, view]));
    const targetViews = new Map(target.map((view) => [view.name, view]));

    for (const view of target) {
      const live = currentViews.get(view.name);
      if (live !== undefined && live.sql === view.sql) continue;
      if (live !== undefined) {
        steps.push({
          sql: `DROP VIEW ${quoteIdentifier(view.name)};`,
          destructive: false,
          detail: `Replace view ${view.name}.`,
        });
      }
      steps.push({
        sql: view.sql.trim().replace(/;\s*$/, "") + ";",
        destructive: false,
        detail: `Create view ${view.name}.`,
      });
    }

    for (const view of current) {
      if (targetViews.has(view.name)) continue;
      steps.push({
        sql: `DROP VIEW ${quoteIdentifier(view.name)};`,
        destructive: false,
        detail: `Drop view ${view.name}.`,
      });
    }

    if (warnings.length > 0) {
      warnings.push("Views that depend on a rebuilt table must be recreated.");
    }
  }
}

function sameColumn(left: ColumnSchema, right: ColumnSchema): boolean {
  return (
    left.type === right.type &&
    left.nullable === right.nullable &&
    left.default === right.default &&
    left.autoIncrement === right.autoIncrement &&
    JSON.stringify(left.generated) === JSON.stringify(right.generated)
  );
}

function sameIndex(
  left: TableSchema["indexes"][number],
  right: TableSchema["indexes"][number],
): boolean {
  return (
    left.unique === right.unique &&
    left.partial === right.partial &&
    JSON.stringify(left.columns) === JSON.stringify(right.columns) &&
    left.sql === right.sql
  );
}

function render(steps: readonly MigrationStep[], warnings: readonly string[]): string {
  const lines = [
    "-- Generated by @kerpa/schema. Review before applying.",
    "",
  ];
  for (const warning of warnings) lines.push(`-- WARNING: ${warning}`);
  if (warnings.length > 0) lines.push("");

  for (const step of steps) {
    lines.push(`-- ${step.detail}${step.destructive ? " (destructive)" : ""}`);
    lines.push(step.sql);
    lines.push("");
  }
  return lines.join("\n");
}
