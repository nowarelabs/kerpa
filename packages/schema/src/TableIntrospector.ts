// Reads one table from a live database.
//
// Only PRAGMAs are issued. DDL text is consulted solely for facts the pragmas
// do not expose: AUTOINCREMENT, STRICT, WITHOUT ROWID and DEFERRABLE.

import { Affinity } from "./Affinity.js";
import { DdlReader } from "./DdlReader.js";
import type { SchemaSource } from "./SchemaSource.js";
import type { ColumnSchema, ForeignKeySchema, IndexSchema, TableSchema } from "./types.js";

interface TableInfoRow {
  name: string;
  type: string | null;
  notnull: number;
  dflt_value: string | null;
  pk: number;
  hidden: number;
}

interface ForeignKeyRow {
  id: number;
  seq: number;
  table: string;
  from: string | null;
  to: string | null;
  on_update: string | null;
  on_delete: string | null;
}

interface IndexListRow {
  name: string;
  unique: number;
  origin: string;
  partial: number;
}

interface IndexInfoRow {
  seqno: number;
  name: string | null;
}

export class TableIntrospector {
  constructor(private readonly source: SchemaSource) {}

  async introspect(name: string, ddl: string): Promise<TableSchema> {
    const info = await this.source.all<TableInfoRow>(
      `PRAGMA table_xinfo(${TableIntrospector.literal(name)})`,
    );
    const primaryKey = info
      .filter((column) => column.pk > 0)
      .sort((a, b) => a.pk - b.pk)
      .map((column) => column.name);

    const { uniques, indexes } = await this.indexes(name);

    return {
      name,
      columns: this.columns(info, primaryKey, ddl),
      primaryKey,
      foreignKeys: await this.foreignKeys(name, TableIntrospector.deferredTargets(ddl)),
      uniques,
      indexes,
      strict: /\bstrict\b/i.test(ddl),
      withoutRowid: /\bwithout\s+rowid\b/i.test(ddl),
    };
  }

  private columns(info: TableInfoRow[], primaryKey: string[], ddl: string): ColumnSchema[] {
    const keys = new Set(primaryKey);
    const autoIncrement = /\bautoincrement\b/i.test(ddl);
    const parsed = new DdlReader(ddl).load().tables[0];
    const generated = new Map(
      parsed?.columns
        .filter((column) => column.generated !== null)
        .map((column) => [column.name, column.generated]),
    );

    return info
      .filter((column) => column.name !== "" && column.hidden !== 1)
      .map((column) => ({
        name: column.name,
        type: column.type ?? "",
        affinity: Affinity.of(column.type ?? ""),
        nullable: column.notnull === 0 && !keys.has(column.name),
        primaryKey: keys.has(column.name),
        default: column.dflt_value,
        autoIncrement: autoIncrement && keys.has(column.name),
        generated: generated.get(column.name) ?? null,
      }));
  }

  private async foreignKeys(name: string, deferred: Set<string>): Promise<ForeignKeySchema[]> {
    const rows = await this.source.all<ForeignKeyRow>(
      `PRAGMA foreign_key_list(${TableIntrospector.literal(name)})`,
    );
    const groups = new Map<number, ForeignKeyRow[]>();

    for (const row of rows) {
      const group = groups.get(row.id);
      if (group) group.push(row);
      else groups.set(row.id, [row]);
    }

    const keys: ForeignKeySchema[] = [];
    for (const group of [...groups.values()].sort((a, b) => a[0]!.id - b[0]!.id)) {
      const first = group[0]!;
      keys.push({
        columns: group
          .sort((a, b) => a.seq - b.seq)
          .map((row) => row.from)
          .filter((column): column is string => column !== null),
        table: first.table,
        toColumns: group.filter((row) => row.to !== null).map((row) => row.to as string),
        onDelete: TableIntrospector.action(first.on_delete),
        onUpdate: TableIntrospector.action(first.on_update),
        deferred: deferred.has(first.table.toLowerCase()),
      });
    }
    return keys;
  }

  private async indexes(name: string): Promise<{ uniques: string[][]; indexes: IndexSchema[] }> {
    const uniques: string[][] = [];
    const indexes: IndexSchema[] = [];

    const list = await this.source.all<IndexListRow>(
      `PRAGMA index_list(${TableIntrospector.literal(name)})`,
    );

    for (const entry of list) {
      if (entry.origin === "pk") continue;

      const detail = await this.source.all<IndexInfoRow>(
        `PRAGMA index_info(${TableIntrospector.literal(entry.name)})`,
      );
      const columns = detail
        .filter((row) => row.name !== null && row.name !== "")
        .sort((a, b) => a.seqno - b.seqno)
        .map((row) => row.name as string);

      if (columns.length === 0) continue;

      if (entry.origin === "u") {
        uniques.push(columns);
        continue;
      }

      indexes.push({
        name: entry.name,
        columns,
        unique: entry.unique === 1,
        partial: entry.partial === 1,
      });
    }

    return { uniques, indexes };
  }

  /** Quotes a value as a SQLite string literal for a PRAGMA argument. */
  private static literal(value: string): string {
    return `'${value.replaceAll("'", "''")}'`;
  }

  /** `NO ACTION` is SQLite's default, so it is stored as null. */
  private static action(action: string | null): string | null {
    if (action === null) return null;
    const value = action.toLowerCase().replaceAll("_", " ");
    return value === "no action" ? null : value;
  }

  /**
   * `foreign_key_list` does not expose DEFERRABLE, so it is read from the table
   * DDL. Every reference to a target that is declared deferrable anywhere in the
   * table is treated as deferred, which matches how generated migrations use it.
   */
  private static deferredTargets(ddl: string): Set<string> {
    const deferred = new Set<string>();
    const pattern = /\breferences\s+("?[\w$]+"?)[^,)]*?\bdeferrable\b/gi;
    for (const match of ddl.matchAll(pattern)) {
      deferred.add(match[1]!.replaceAll('"', "").toLowerCase());
    }
    return deferred;
  }
}
