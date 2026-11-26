// SQL text with two views of the same characters.
//
// `text` has comments blanked out. `masked` is `text` with string literals and
// quoted identifiers overwritten by a non-space sentinel, so keywords, commas
// and parentheses inside them are never mistaken for syntax. Both views always
// have the same length, so an offset into one is an offset into the other.

export interface NameEnd {
  name: string;
  end: number;
}

type ScanState = "code" | "single" | "double" | "backtick" | "bracket" | "line" | "block";

export class SqlSource {
  private constructor(
    readonly text: string,
    readonly masked: string,
  ) {}

  /** Blanks comments, then masks strings. */
  static of(sql: string): SqlSource {
    const cleaned = SqlSource.stripComments(sql);
    return new SqlSource(cleaned, SqlSource.mask(cleaned));
  }

  get length(): number {
    return this.text.length;
  }

  slice(start: number, end?: number): SqlSource {
    return new SqlSource(this.text.slice(start, end), this.masked.slice(start, end));
  }

  trimStart(): SqlSource {
    return this.slice(this.masked.length - this.masked.trimStart().length);
  }

  skipSpace(start: number): number {
    let pos = start;
    while (pos < this.masked.length && /\s/.test(this.masked[pos]!)) pos++;
    return pos;
  }

  /** The offset of the next `;`, or the end of the text. */
  statementEnd(start: number): number {
    const end = this.masked.indexOf(";", start);
    return end === -1 ? this.masked.length : end;
  }

  /** The offset of the `)` that closes the `(` at `open`, or -1. */
  matchingParen(open: number): number {
    let depth = 0;
    for (let i = open; i < this.masked.length; i++) {
      const char = this.masked[i]!;
      if (char === "(") depth++;
      else if (char === ")") {
        depth--;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  /** The offset of the quote that closes the one at `start`, honouring doubled quotes, or -1. */
  closingQuote(start: number, quote: string): number {
    for (let i = start + 1; i < this.text.length; i++) {
      if (this.text[i] !== quote) continue;
      if (this.text[i + 1] === quote) {
        i++;
        continue;
      }
      return i;
    }
    return -1;
  }

  /** Splits on commas that are not nested in parentheses. */
  splitTopLevel(): SqlSource[] {
    const segments: SqlSource[] = [];
    let start = 0;
    let depth = 0;

    for (let i = 0; i < this.masked.length; i++) {
      const char = this.masked[i]!;
      if (char === "(") depth++;
      else if (char === ")") depth--;
      else if (char === "," && depth === 0) {
        segments.push(this.slice(start, i));
        start = i + 1;
      }
    }
    segments.push(this.slice(start));
    return segments;
  }

  /** A bare, double-quoted, backtick-quoted or bracketed identifier. */
  readIdentifier(start: number): NameEnd {
    const pos = this.skipSpace(start);
    if (pos >= this.text.length) return { name: "", end: pos };

    const first = this.text[pos]!;
    if (first === '"' || first === "`") {
      const close = this.closingQuote(pos, first);
      if (close === -1) return { name: "", end: pos };
      const raw = this.text.slice(pos + 1, close).replaceAll(first + first, first);
      return { name: raw, end: close + 1 };
    }
    if (first === "[") {
      const close = this.text.indexOf("]", pos + 1);
      if (close === -1) return { name: "", end: pos };
      return { name: this.text.slice(pos + 1, close), end: close + 1 };
    }

    const match = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(this.text.slice(pos));
    if (!match) return { name: "", end: pos };
    return { name: match[0], end: pos + match[0].length };
  }

  /** An identifier with an optional `schema.` prefix, which is dropped. */
  readQualifiedName(start: number): NameEnd {
    const first = this.readIdentifier(start);
    const pos = this.skipSpace(first.end);
    if (this.text[pos] !== ".") return first;

    const second = this.readIdentifier(pos + 1);
    return second.name ? second : first;
  }

  /** The leading identifier of every comma-separated item. */
  names(): string[] {
    return this.splitTopLevel()
      .map((segment) => segment.readIdentifier(0).name)
      .filter(Boolean);
  }

  /** The names inside the first parenthesised list, or an empty list. */
  parenNames(): string[] {
    const open = this.masked.indexOf("(");
    if (open === -1) return [];
    const close = this.matchingParen(open);
    if (close === -1) return [];
    return this.slice(open + 1, close).names();
  }

  private static stripComments(sql: string): string {
    const output = [...sql];
    let state: ScanState = "code";

    for (let i = 0; i < sql.length; i++) {
      const char = sql[i]!;
      const next = sql[i + 1];

      if (state === "line") {
        if (char === "\n") state = "code";
        else output[i] = " ";
        continue;
      }
      if (state === "block") {
        output[i] = " ";
        if (char === "*" && next === "/") {
          output[i + 1] = " ";
          i++;
          state = "code";
        }
        continue;
      }
      if (state === "single") {
        if (char === "'") {
          if (next === "'") i++;
          else state = "code";
        }
        continue;
      }
      if (state === "double") {
        if (char === '"') {
          if (next === '"') i++;
          else state = "code";
        }
        continue;
      }
      if (state === "backtick") {
        if (char === "`") state = "code";
        continue;
      }
      if (state === "bracket") {
        if (char === "]") state = "code";
        continue;
      }

      if (char === "-" && next === "-") {
        output[i] = " ";
        output[i + 1] = " ";
        i++;
        state = "line";
      } else if (char === "/" && next === "*") {
        output[i] = " ";
        output[i + 1] = " ";
        i++;
        state = "block";
      } else if (char === "'") state = "single";
      else if (char === '"') state = "double";
      else if (char === "`") state = "backtick";
      else if (char === "[") state = "bracket";
    }

    return output.join("");
  }

  private static mask(sql: string): string {
    const output = [...sql];
    let state: "code" | "single" | "double" | "backtick" | "bracket" = "code";

    for (let i = 0; i < sql.length; i++) {
      const char = sql[i]!;
      const next = sql[i + 1];

      if (state === "single" || state === "double") {
        const quote = state === "single" ? "'" : '"';
        output[i] = "x";
        if (char === quote) {
          if (next === quote) {
            output[i + 1] = "x";
            i++;
          } else state = "code";
        }
        continue;
      }
      if (state === "backtick") {
        output[i] = "x";
        if (char === "`") state = "code";
        continue;
      }
      if (state === "bracket") {
        output[i] = "x";
        if (char === "]") state = "code";
        continue;
      }

      if (char === "'") {
        output[i] = "x";
        state = "single";
      } else if (char === '"') {
        output[i] = "x";
        state = "double";
      } else if (char === "`") {
        output[i] = "x";
        state = "backtick";
      } else if (char === "[") {
        output[i] = "x";
        state = "bracket";
      }
    }

    return output.join("");
  }
}
