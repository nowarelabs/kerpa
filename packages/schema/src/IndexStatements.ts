// Applies CREATE INDEX and DROP INDEX to tables parsed so far.

import type { SqlSource } from "./SqlSource.js";
import type { IndexSchema, TableSchema } from "./types.js";

export class IndexStatements {
  constructor(
    private readonly tables: Map<string, TableSchema>,
    private readonly source: SqlSource,
  ) {}

  /** `after` is the offset just past `CREATE [UNIQUE] INDEX`. */
  create(after: number, unique: boolean, sql?: string): void {
    const { masked } = this.source;

    let pos = this.source.skipSpace(after);
    const ifNotExists = /^if\s+not\s+exists\b/i.exec(masked.slice(pos));
    if (ifNotExists) pos += ifNotExists[0].length;

    const { name, end } = this.source.readQualifiedName(pos);
    if (!name) return;

    const on = /^\s*on\b/i.exec(masked.slice(end));
    if (!on) return;
    pos = end + on[0].length;

    const table = this.tables.get(this.source.readQualifiedName(pos).name);
    if (!table) return;

    const open = masked.indexOf("(", pos);
    if (open === -1) return;
    const close = this.source.matchingParen(open);
    if (close === -1) return;

    const suffix = masked.slice(close + 1, this.source.statementEnd(close));
    const index: IndexSchema = {
      name,
      columns: this.indexColumns(open + 1, close),
      unique,
      partial: /\bwhere\b/i.test(suffix),
      ...(sql !== undefined ? { sql } : {}),
    };

    const existing = table.indexes.findIndex((entry) => entry.name === name);
    if (existing === -1) table.indexes.push(index);
    else table.indexes[existing] = index;
  }

  private indexColumns(start: number, end: number): string[] {
    return this.source
      .slice(start, end)
      .splitTopLevel()
      .map((segment) => {
        const term = segment.trimStart();
        const identifier = term.readIdentifier(0);
        const suffix = term.slice(identifier.end).masked.trimStart();
        return identifier.name && /^(?:$|collate\b|asc\b|desc\b)/i.test(suffix)
          ? identifier.name
          : "";
      })
      .filter(Boolean);
  }

  /** `after` is the offset just past `DROP INDEX`. */
  drop(after: number): void {
    let pos = this.source.skipSpace(after);
    const ifExists = /^if\s+exists\b/i.exec(this.source.masked.slice(pos));
    if (ifExists) pos += ifExists[0].length;

    const name = this.source.readQualifiedName(pos).name;
    if (!name) return;

    for (const table of this.tables.values()) {
      table.indexes = table.indexes.filter((index) => index.name !== name);
    }
  }
}
