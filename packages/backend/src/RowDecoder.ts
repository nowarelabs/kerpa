// Turns positional driver rows into plain objects keyed by column name.

import type { ResultSet, Row, RowObject } from "./SqlTypes.js";

export class RowDecoder {
  static object<T = RowObject>(columns: string[], row: Row): T {
    const out: RowObject = {};
    for (let i = 0; i < columns.length; i++) {
      out[columns[i]!] = row[i] ?? null;
    }
    return out as T;
  }

  /**
   * The first row of one statement in a batch result, decoded the same way
   * `Database.get()` decodes a single result. Null means no row matched.
   */
  static first<T = RowObject>(set: ResultSet): T | null {
    const row = set.rows[0];
    return row ? RowDecoder.object<T>(set.columns, row) : null;
  }

  static all<T = RowObject>(set: ResultSet): T[] {
    return set.rows.map((row) => RowDecoder.object<T>(set.columns, row));
  }
}
