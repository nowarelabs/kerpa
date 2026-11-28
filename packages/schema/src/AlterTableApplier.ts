// Applies one ALTER TABLE statement to tables parsed so far.
//
// Supported: ADD [COLUMN], DROP [COLUMN], RENAME TO, RENAME [COLUMN] ... TO.

import { Affinity } from "./Affinity.js";
import { ColumnParser } from "./ColumnParser.js";
import { isNullable } from "./ColumnRules.js";
import type { SqlSource } from "./SqlSource.js";
import type { TableSchema } from "./types.js";

export class AlterTableApplier {
  constructor(
    private readonly tables: Map<string, TableSchema>,
    private readonly source: SqlSource,
  ) {}

  /** `after` is the offset just past the `ALTER TABLE` keywords. */
  apply(after: number): void {
    const { name, end } = this.source.readQualifiedName(after);
    const table = name ? this.tables.get(name) : undefined;
    if (!table) return;

    const action = this.source.slice(end, this.source.statementEnd(end)).trimStart();

    if (this.add(table, action)) return;
    if (this.drop(table, action)) return;
    if (this.renameTable(table, action)) return;
    this.renameColumn(table, action);
  }

  private add(table: TableSchema, action: SqlSource): boolean {
    const keyword = /^add\s+(?:column\s+)?/i.exec(action.masked);
    if (!keyword) return false;

    const parsed = new ColumnParser(action.slice(keyword[0].length)).parse();
    if (!parsed) return true;

    const { column, foreignKey } = parsed;
    column.affinity = Affinity.of(column.type, table.strict);
    const existing = table.columns.findIndex((entry) => entry.name === column.name);
    if (existing === -1) table.columns.push(column);
    else table.columns[existing] = column;

    if (foreignKey) table.foreignKeys.push({ ...foreignKey, columns: [column.name] });
    if (parsed.unique) table.uniques.push([column.name]);
    if (column.primaryKey && !table.primaryKey.includes(column.name)) {
      table.primaryKey.push(column.name);
    }
    column.nullable = isNullable(table, column, !column.nullable);
    return true;
  }

  private drop(table: TableSchema, action: SqlSource): boolean {
    const keyword = /^drop\s+(?:column\s+)?/i.exec(action.masked);
    if (!keyword) return false;

    const column = action.readIdentifier(keyword[0].length).name;
    if (!column) return true;

    table.columns = table.columns.filter((entry) => entry.name !== column);
    table.primaryKey = table.primaryKey.filter((entry) => entry !== column);
    table.uniques = table.uniques.filter((unique) => !unique.includes(column));
    table.indexes = table.indexes.filter((index) => !index.columns.includes(column));
    table.foreignKeys = table.foreignKeys.filter(
      (foreignKey) =>
        !foreignKey.columns.includes(column) && !foreignKey.toColumns.includes(column),
    );
    return true;
  }

  private renameTable(table: TableSchema, action: SqlSource): boolean {
    const keyword = /^rename\s+to\s+/i.exec(action.masked);
    if (!keyword) return false;

    const next = action.readIdentifier(keyword[0].length).name;
    if (!next) return true;

    const previous = table.name;
    this.tables.delete(previous);
    table.name = next;
    this.tables.set(next, table);

    for (const other of this.tables.values()) {
      for (const foreignKey of other.foreignKeys) {
        if (foreignKey.table === previous) foreignKey.table = next;
      }
    }
    return true;
  }

  private renameColumn(table: TableSchema, action: SqlSource): void {
    const keyword = /^rename\s+(?:column\s+)?/i.exec(action.masked);
    if (!keyword) return;

    const from = action.readIdentifier(keyword[0].length).name;
    const to = /\bto\s+/i.exec(action.masked.slice(keyword[0].length));
    if (!from || !to) return;

    const target = action.readIdentifier(keyword[0].length + to.index + to[0].length).name;
    if (!target) return;

    const swap = (entry: string): string => (entry === from ? target : entry);

    const column = table.columns.find((entry) => entry.name === from);
    if (column) column.name = target;
    table.primaryKey = table.primaryKey.map(swap);
    table.uniques = table.uniques.map((unique) => unique.map(swap));
    table.indexes = table.indexes.map((index) => ({ ...index, columns: index.columns.map(swap) }));
    table.foreignKeys = table.foreignKeys.map((foreignKey) => ({
      ...foreignKey,
      columns: foreignKey.columns.map(swap),
      toColumns: foreignKey.toColumns.map(swap),
    }));
  }
}
