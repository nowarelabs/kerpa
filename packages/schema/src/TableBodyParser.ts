// Reads what sits between the parentheses of CREATE TABLE: column definitions
// and table constraints.

import { Affinity } from "./Affinity.js";
import { ColumnParser } from "./ColumnParser.js";
import { isNullable } from "./ColumnRules.js";
import { ForeignKeyParser } from "./ForeignKeyParser.js";
import type { SqlSource } from "./SqlSource.js";
import type { ColumnSchema, ForeignKeySchema, TableSchema } from "./types.js";

export class TableBodyParser {
  constructor(
    private readonly name: string,
    private readonly body: SqlSource,
    private readonly strict: boolean,
    private readonly withoutRowid: boolean,
  ) {}

  parse(): TableSchema {
    const columns: ColumnSchema[] = [];
    const foreignKeys: ForeignKeySchema[] = [];
    const uniques: string[][] = [];
    let primaryKey: string[] = [];

    for (const segment of this.body.splitTopLevel()) {
      if (!segment.text.trim()) continue;

      const rest = this.withoutConstraintName(segment);
      const keyword = /^(primary\s+key|unique|foreign\s+key|check)\b/i.exec(rest.masked);

      if (keyword) {
        const kind = keyword[1]!.toLowerCase().replace(/\s+/g, " ");
        if (kind === "primary key") {
          primaryKey = rest.parenNames();
        } else if (kind === "unique") {
          const names = rest.parenNames();
          if (names.length) uniques.push(names);
        } else if (kind === "foreign key") {
          const foreignKey = new ForeignKeyParser(rest).tableLevel();
          if (foreignKey) foreignKeys.push(foreignKey);
        }
        continue;
      }

      const parsed = new ColumnParser(segment).parse();
      if (!parsed) continue;

      columns.push(parsed.column);
      if (parsed.foreignKey) {
        foreignKeys.push({
          ...parsed.foreignKey,
          columns: [parsed.column.name],
        });
      }
      if (parsed.unique) uniques.push([parsed.column.name]);
      if (parsed.column.primaryKey && primaryKey.length === 0) primaryKey = [parsed.column.name];
    }

    if (primaryKey.length === 0) {
      primaryKey = columns.filter((column) => column.primaryKey).map((column) => column.name);
    }
    const context = {
      primaryKey,
      strict: this.strict,
      withoutRowid: this.withoutRowid,
    };
    for (const column of columns) {
      column.primaryKey = primaryKey.includes(column.name);
      column.affinity = Affinity.of(column.type, this.strict);
      column.nullable = isNullable(context, column, !column.nullable);
    }

    return {
      name: this.name,
      columns,
      primaryKey,
      foreignKeys,
      uniques,
      indexes: [],
      strict: this.strict,
      withoutRowid: this.withoutRowid,
    };
  }

  /** Drops a leading `CONSTRAINT name` so the constraint keyword comes first. */
  private withoutConstraintName(segment: SqlSource): SqlSource {
    const trimmed = segment.trimStart();
    const leading = /^constraint\s+/i.exec(trimmed.masked);
    if (!leading) return trimmed;

    const afterKeyword = trimmed.slice(leading[0].length);
    const name = afterKeyword.readIdentifier(0);
    return afterKeyword.slice(name.end).trimStart();
  }
}
