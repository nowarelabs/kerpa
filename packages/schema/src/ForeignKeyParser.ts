// Reads REFERENCES clauses: the inline form on a column and the table-level
// `FOREIGN KEY (...) REFERENCES ...` form.

import type { SqlSource } from "./SqlSource.js";
import type { ForeignKeySchema } from "./types.js";

interface Target {
  table: string;
  toColumns: string[];
  /** The masked text after the target, where ON DELETE/UPDATE and DEFERRABLE live. */
  tail: string;
}

export class ForeignKeyParser {
  constructor(private readonly source: SqlSource) {}

  /** `... REFERENCES parent(id) ...` inside a column definition. The owner column is filled in later. */
  inline(): ForeignKeySchema | null {
    const match = /\breferences\b/i.exec(this.source.masked);
    if (!match) return null;

    const target = this.target(match.index + match[0].length);
    if (!target) return null;

    return this.build([], target);
  }

  /** `FOREIGN KEY (a, b) REFERENCES parent(x, y) ...` as a table constraint. */
  tableLevel(): ForeignKeySchema | null {
    const { masked } = this.source;
    const key = /^foreign\s+key\b/i.exec(masked);
    if (!key) return null;

    const open = this.source.skipSpace(key[0].length);
    if (masked[open] !== "(") return null;
    const close = this.source.matchingParen(open);
    if (close === -1) return null;
    const columns = this.source.slice(open + 1, close).names();

    const references = /\breferences\b/i.exec(masked.slice(close + 1));
    if (!references) return null;

    const target = this.target(close + 1 + references.index + references[0].length);
    if (!target) return null;

    return this.build(columns, target);
  }

  private target(start: number): Target | null {
    const table = this.source.readIdentifier(start);
    if (!table.name) return null;

    let pos = this.source.skipSpace(table.end);
    let toColumns: string[] = [];
    if (this.source.masked[pos] === "(") {
      const close = this.source.matchingParen(pos);
      if (close !== -1) {
        toColumns = this.source.slice(pos + 1, close).names();
        pos = close + 1;
      }
    }

    return {
      table: table.name,
      toColumns,
      tail: this.source.masked.slice(pos),
    };
  }

  private build(columns: string[], target: Target): ForeignKeySchema {
    const deferrable =
      !/\bnot\s+deferrable\b/i.test(target.tail) && /\bdeferrable\b/i.test(target.tail);
    const initiallyDeferred = deferrable && /\binitially\s+deferred\b/i.test(target.tail);
    return {
      columns,
      table: target.table,
      toColumns: target.toColumns,
      onDelete: ForeignKeyParser.action(target.tail, "delete"),
      onUpdate: ForeignKeyParser.action(target.tail, "update"),
      deferred: deferrable,
      ...(initiallyDeferred ? { initiallyDeferred: true } : {}),
    };
  }

  private static action(tail: string, verb: "delete" | "update"): string | null {
    const match = new RegExp(
      `\\bon\\s+${verb}\\s+(cascade|restrict|set\\s+null|set\\s+default|no\\s+action)`,
      "i",
    ).exec(tail);
    return match ? match[1]!.toLowerCase().replace(/\s+/g, " ") : null;
  }
}
