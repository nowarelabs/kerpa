// Reads the canonical model from a live SQLite database.
//
// A migrated database is the accurate schema. `DdlReader` is the portable
// fallback for CI and for projects that do not keep a database on disk.

import type { SchemaSource } from "./SchemaSource.js";
import { SchemaReader } from "./SchemaReader.js";
import { TableIntrospector } from "./TableIntrospector.js";
import type { SchemaBody, TableSchema, ViewSchema } from "./types.js";

interface ObjectRow {
  name: string;
  type: "table" | "view";
  sql: string | null;
}

export class DatabaseReader extends SchemaReader {
  constructor(private readonly source: SchemaSource) {
    super();
  }

  override async load(): Promise<SchemaBody> {
    const objects = await this.source.all<ObjectRow>(
      `SELECT name, type, sql FROM sqlite_master
        WHERE type IN ('table', 'view')
          AND name NOT LIKE 'sqlite_%'
          AND name NOT LIKE '\\_kerpa\\_%' ESCAPE '\\'
        ORDER BY name`,
    );

    const introspector = new TableIntrospector(this.source);
    const tables: TableSchema[] = [];
    const views: ViewSchema[] = [];
    for (const object of objects) {
      if (object.type === "view") {
        if (object.sql) views.push({ name: object.name, sql: object.sql });
      } else {
        tables.push(await introspector.introspect(object.name, object.sql ?? ""));
      }
    }

    this.resolveImplicitTargets(tables);
    return { tables, ...(views.length > 0 ? { views } : {}) };
  }

  /**
   * `foreign_key_list` leaves `to` null when the reference names no column:
   * SQLite then targets the referenced table's primary key.
   */
  private resolveImplicitTargets(tables: TableSchema[]): void {
    const byName = new Map(tables.map((table) => [table.name.toLowerCase(), table]));

    for (const table of tables) {
      for (const foreignKey of table.foreignKeys) {
        if (foreignKey.toColumns.length > 0) continue;
        const target = byName.get(foreignKey.table.toLowerCase());
        if (target) foreignKey.toColumns = [...target.primaryKey];
      }
    }
  }
}
