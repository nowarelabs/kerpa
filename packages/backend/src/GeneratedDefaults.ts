// Fills the columns the caller does not need to supply.

import type { TableMeta } from "./table.js";

export interface FilledRow {
  row: Record<string, unknown>;
  /** The columns that were generated rather than supplied. */
  generated: string[];
}

export class GeneratedDefaults {
  constructor(
    private readonly id: () => string,
    private readonly now: () => number,
  ) {}

  fill(meta: TableMeta, row: Record<string, unknown>): FilledRow {
    const filled = { ...row };
    const generated: string[] = [];
    for (const [column, strategy] of Object.entries(meta.defaults)) {
      if (!meta.writable.includes(column) || filled[column] !== undefined) continue;
      filled[column] = strategy === "now" ? this.now() : this.id();
      generated.push(column);
    }
    return { row: filled, generated };
  }
}
