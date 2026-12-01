export type SqlToken =
  | {
      kind: "word" | "number" | "placeholder" | "positional" | "semicolon" | "symbol";
      value: string;
      start: number;
      end: number;
    }
  | {
      kind: "quoted";
      value: string;
      content: string;
      quote: "string" | "identifier";
      start: number;
      end: number;
    };

export interface SqlDiagnostic {
  readonly start: number;
  readonly length: number;
  readonly messageText: string;
}

export interface SqlScan {
  readonly sql: string;
  readonly paramNames: readonly string[];
  readonly placeholders: readonly string[];
  readonly tokens: readonly SqlToken[];
  readonly diagnostics: readonly SqlDiagnostic[];
}

const MULTI_SYMBOLS = new Set(["<=", ">=", "<>", "!=", "==", "||", "->", "->>", "::", "<<", ">>"]);

export function scanSql(source: string): SqlScan {
  if (typeof source !== "string") throw new TypeError("SQL must be a string.");

  const output: string[] = [];
  const tokens: SqlToken[] = [];
  const diagnostics: SqlDiagnostic[] = [];
  const paramNames: string[] = [];
  const placeholders: string[] = [];
  const seen = new Set<string>();
  let offset = 0;

  while (offset < source.length) {
    const char = source[offset]!;
    const next = source[offset + 1];

    if (/\s/.test(char)) {
      const start = offset;
      offset += 1;
      while (offset < source.length && /\s/.test(source[offset]!)) offset += 1;
      output.push(source.slice(start, offset));
      continue;
    }

    if (char === "-" && next === "-") {
      const start = offset;
      offset += 2;
      while (offset < source.length && source[offset] !== "\n" && source[offset] !== "\r")
        offset += 1;
      output.push(source.slice(start, offset));
      continue;
    }

    if (char === "/" && next === "*") {
      const start = offset;
      offset += 2;
      while (offset < source.length && !(source[offset] === "*" && source[offset + 1] === "/")) {
        offset += 1;
      }
      if (offset >= source.length) {
        diagnostics.push({
          start,
          length: source.length - start,
          messageText: "SQL contains an unterminated block comment.",
        });
        output.push(source.slice(start));
        break;
      }
      offset += 2;
      output.push(source.slice(start, offset));
      continue;
    }

    if (char === "'" || char === '"' || char === "`" || char === "[") {
      const start = offset;
      const closing = char === "[" ? "]" : char;
      offset += 1;
      let content = "";
      let closed = false;
      while (offset < source.length) {
        if (source[offset] === closing) {
          if (source[offset + 1] === closing) {
            content += closing;
            offset += 2;
            continue;
          }
          offset += 1;
          closed = true;
          break;
        }
        content += source[offset];
        offset += 1;
      }
      if (!closed) {
        diagnostics.push({
          start,
          length: offset - start,
          messageText: "SQL contains an unterminated quoted value or identifier.",
        });
      }
      tokens.push({
        kind: "quoted",
        value: source.slice(start, offset),
        content,
        quote: char === "'" ? "string" : "identifier",
        start,
        end: offset,
      });
      output.push(source.slice(start, offset));
      continue;
    }

    if (char === "?") {
      tokens.push({ kind: "positional", value: char, start: offset, end: offset + 1 });
      output.push(char);
      offset += 1;
      continue;
    }

    if ((char === ":" || char === "@" || char === "$") && isSqlNameStart(next)) {
      const start = offset;
      offset += 1;
      while (offset < source.length && isSqlNamePart(source[offset]!)) offset += 1;
      const name = source.slice(start + 1, offset);
      placeholders.push(name);
      if (!seen.has(name)) {
        seen.add(name);
        paramNames.push(name);
      }
      tokens.push({ kind: "placeholder", value: name, start, end: offset });
      output.push("?");
      // Skip reylo-style type casts: :param::int, :param::text, :param::nullable(text),
      // :param::json('...'), :param::real, etc. These are type hints, not SQL.
      if (source[offset] === ":" && source[offset + 1] === ":") {
        offset += 2;
        // consume the type name
        while (offset < source.length && isSqlNamePart(source[offset]!)) offset += 1;
        // consume optional parenthesized argument: ::nullable(text), ::json('...')
        if (offset < source.length && source[offset] === "(") {
          let depth = 0;
          while (offset < source.length) {
            if (source[offset] === "(") depth += 1;
            else if (source[offset] === ")") {
              depth -= 1;
              offset += 1;
              if (depth === 0) break;
              continue;
            }
            offset += 1;
          }
        }
      }
      continue;
    }

    if (/\d/.test(char) || (char === "." && /\d/.test(next ?? ""))) {
      const start = offset;
      if (char === "0" && (next === "x" || next === "X")) {
        offset += 2;
        while (offset < source.length && /[0-9A-Fa-f]/.test(source[offset]!)) offset += 1;
      } else {
        while (offset < source.length && /\d/.test(source[offset]!)) offset += 1;
        if (source[offset] === ".") {
          offset += 1;
          while (offset < source.length && /\d/.test(source[offset]!)) offset += 1;
        }
        if (source[offset] === "e" || source[offset] === "E") {
          offset += 1;
          if (source[offset] === "+" || source[offset] === "-") offset += 1;
          while (offset < source.length && /\d/.test(source[offset]!)) offset += 1;
        }
      }
      const value = source.slice(start, offset);
      tokens.push({ kind: "number", value, start, end: offset });
      output.push(value);
      continue;
    }

    if (isSqlNameStart(char)) {
      const start = offset;
      offset += 1;
      while (offset < source.length && (isSqlNamePart(source[offset]!) || source[offset] === "$"))
        offset += 1;
      const value = source.slice(start, offset);
      tokens.push({ kind: "word", value, start, end: offset });
      output.push(value);
      continue;
    }

    const pair = source.slice(offset, offset + 2);
    if (MULTI_SYMBOLS.has(pair)) {
      tokens.push({ kind: "symbol", value: pair, start: offset, end: offset + 2 });
      output.push(pair);
      offset += 2;
      continue;
    }

    tokens.push({
      kind: char === ";" ? "semicolon" : "symbol",
      value: char,
      start: offset,
      end: offset + 1,
    });
    output.push(char);
    offset += 1;
  }

  return { sql: output.join(""), paramNames, placeholders, tokens, diagnostics };
}

export function isSqlNameStart(char: string | undefined): boolean {
  return char !== undefined && /[A-Za-z_\u0080-\uffff]/.test(char);
}

export function isSqlNamePart(char: string): boolean {
  return /[A-Za-z0-9_$\u0080-\uffff]/.test(char);
}
