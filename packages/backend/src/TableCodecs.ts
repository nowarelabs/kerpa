// Runtime codecs for columns SQLite stores as TEXT/INTEGER but TypeScript
// exposes as structured values.
//
// A table schema can declare a column codec (`json` or `boolean`). The planner
// encodes caller values before binding and generated services decode rows on
// the way out, so every writer and reader agrees on the stored representation.

import type { SqlValue } from "./SqlTypes.js";
import type { ColumnCodec, TableMeta } from "./table.js";

export class TableCodecs {
  /** Encode one caller value into the SQLite representation. */
  static encode(meta: TableMeta, column: string, value: unknown): unknown {
    const codec = meta.codecs?.[column];
    if (codec === undefined || value === undefined || value === null) return value;

    switch (codec) {
      case "json":
        return typeof value === "string" ? value : JSON.stringify(value);
      case "boolean":
        return value ? 1 : 0;
    }
  }

  /** Encode every codec-backed column present on a row. */
  static encodeRow(
    meta: TableMeta,
    row: Record<string, unknown>,
  ): Record<string, unknown> {
    if (meta.codecs === undefined) return row;
    const encoded: Record<string, unknown> = { ...row };
    for (const column of Object.keys(meta.codecs)) {
      if (!(column in encoded)) continue;
      encoded[column] = TableCodecs.encode(meta, column, encoded[column]);
    }
    return encoded;
  }

  /** Encode a value bound to one column, returning a SQL-bindable value. */
  static bind(meta: TableMeta, column: string, value: unknown): unknown {
    return TableCodecs.encode(meta, column, value) as SqlValue | null;
  }

  /** Decode one stored value into its TypeScript representation. */
  static decode(meta: TableMeta, column: string, value: unknown): unknown {
    const codec = meta.codecs?.[column];
    if (codec === undefined || value === null || value === undefined) return value;

    switch (codec) {
      case "boolean":
        return Boolean(value);
      case "json":
        if (typeof value !== "string") return value;
        try {
          return JSON.parse(value) as unknown;
        } catch {
          return value;
        }
    }
  }

  /** Decode every codec-backed column present on a row. */
  static decodeRow<T>(
    meta: TableMeta,
    row: object,
  ): T {
    if (meta.codecs === undefined) return row as T;
    const decoded: Record<string, unknown> = { ...row } as Record<string, unknown>;
    for (const column of Object.keys(meta.codecs)) {
      if (!(column in decoded)) continue;
      decoded[column] = TableCodecs.decode(meta, column, decoded[column]);
    }
    return decoded as T;
  }
}
