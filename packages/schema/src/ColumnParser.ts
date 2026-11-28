// Reads one column definition: `name TYPE constraint constraint ...`.

import { Affinity } from "./Affinity.js";
import { ForeignKeyParser } from "./ForeignKeyParser.js";
import type { SqlSource } from "./SqlSource.js";
import type { ColumnSchema, ForeignKeySchema } from "./types.js";

export interface ParsedColumn {
  column: ColumnSchema;
  /** The inline REFERENCES clause, still without its owner column. */
  foreignKey: ForeignKeySchema | null;
  unique: boolean;
}

export class ColumnParser {
  /** Words that end the declared type and begin the constraints. */
  private static readonly CONSTRAINT =
    /^(primary|not|null|unique|default|check|references|collate|generated|as|deferrable|constraint)\b/i;

  /** The same words, as they follow a bare default value. */
  private static readonly AFTER_DEFAULT =
    /^\s+(primary|not|null|unique|default|check|references|collate|generated|deferrable)\b/i;

  constructor(private readonly source: SqlSource) {}

  parse(): ParsedColumn | null {
    const identifier = this.source.readIdentifier(0);
    if (!identifier.name) return null;

    const rest = this.source.slice(identifier.end);
    const typeEnd = this.firstConstraint(rest.masked);
    const type = rest.text.slice(0, typeEnd).trim();
    const constraints = rest.slice(typeEnd);

    const primaryKey = /\bprimary\s+key\b/i.test(constraints.masked);
    const notNull = /\bnot\s+null\b/i.test(constraints.masked);

    return {
      column: {
        name: identifier.name,
        type,
        affinity: Affinity.of(type),
        nullable: !notNull && !primaryKey,
        primaryKey,
        default: this.readDefault(constraints),
        autoIncrement: /\bautoincrement\b/i.test(constraints.masked),
        generated: this.readGenerated(constraints),
      },
      foreignKey: new ForeignKeyParser(constraints).inline(),
      unique: /\bunique\b/i.test(constraints.masked),
    };
  }

  private firstConstraint(masked: string): number {
    let depth = 0;
    for (let i = 0; i < masked.length; i++) {
      const char = masked[i]!;
      if (char === "(") depth++;
      else if (char === ")") depth--;
      else if (depth === 0 && (i === 0 || /\s/.test(masked[i - 1]!))) {
        if (ColumnParser.CONSTRAINT.test(masked.slice(i))) return i;
      }
    }
    return masked.length;
  }

  private readGenerated(constraints: SqlSource): ColumnSchema["generated"] {
    const match = /\b(?:generated\s+always\s+)?as\s*\(/i.exec(constraints.masked);
    if (!match) return null;

    const open = match.index + match[0].length - 1;
    const close = constraints.matchingParen(open);
    if (close === -1) return null;
    return {
      expression: constraints.text.slice(open + 1, close).trim(),
      stored: /\bstored\b/i.test(constraints.masked.slice(close + 1)),
    };
  }

  private readDefault(constraints: SqlSource): string | null {
    const match = /\bdefault\b/i.exec(constraints.masked);
    if (!match) return null;

    const pos = constraints.skipSpace(match.index + match[0].length);
    if (pos >= constraints.length) return null;

    const { text, masked } = constraints;
    const first = text[pos]!;

    if (first === "(") {
      const close = constraints.matchingParen(pos);
      return close === -1 ? null : text.slice(pos, close + 1).trim();
    }
    if (first === "'" || first === '"') {
      const close = constraints.closingQuote(pos, first);
      return close === -1 ? null : text.slice(pos, close + 1).trim();
    }

    // A bare token or a signed number. Stop at a following constraint keyword.
    let end = pos;
    let depth = 0;
    while (end < text.length) {
      const char = text[end]!;
      if (char === "(") depth++;
      else if (char === ")") depth--;
      if (depth === 0 && end > pos) {
        if (ColumnParser.AFTER_DEFAULT.test(masked.slice(end))) break;
        if (char === ",") break;
      }
      end++;
    }
    return text.slice(pos, end).trim() || null;
  }
}
