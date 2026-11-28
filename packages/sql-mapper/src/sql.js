const IDENTIFIER_START = /[A-Za-z_\u0080-\uffff]/;
const IDENTIFIER_PART = /[A-Za-z0-9_$\u0080-\uffff]/;

const MULTI_SYMBOLS = new Set(["<=", ">=", "<>", "!=", "==", "||", "->", "->>", "::"]);

export function tokenize(sql) {
  const tokens = [];
  const diagnostics = [];
  let offset = 0;

  while (offset < sql.length) {
    const char = sql[offset];
    const next = sql[offset + 1];

    if (/\s/.test(char)) {
      offset += 1;
      continue;
    }

    if (char === "-" && next === "-") {
      const end = sql.indexOf("\n", offset + 2);
      offset = end === -1 ? sql.length : end + 1;
      continue;
    }

    if (char === "/" && next === "*") {
      const end = sql.indexOf("*/", offset + 2);
      if (end === -1) {
        diagnostics.push({
          start: offset,
          length: sql.length - offset,
          messageText: "Unterminated SQL block comment.",
        });
        break;
      }
      offset = end + 2;
      continue;
    }

    if (char === "'") {
      const start = offset;
      offset += 1;
      let value = "";
      let closed = false;
      while (offset < sql.length) {
        if (sql[offset] === "'") {
          if (sql[offset + 1] === "'") {
            value += "'";
            offset += 2;
            continue;
          }
          offset += 1;
          closed = true;
          break;
        }
        value += sql[offset];
        offset += 1;
      }
      tokens.push({ type: "string", value, start, end: offset });
      if (!closed) {
        diagnostics.push({ start, length: offset - start, messageText: "Unterminated SQL string." });
      }
      continue;
    }

    if (char === '"' || char === "`") {
      const quote = char;
      const start = offset;
      offset += 1;
      let value = "";
      let closed = false;
      while (offset < sql.length) {
        if (sql[offset] === quote) {
          if (sql[offset + 1] === quote) {
            value += quote;
            offset += 2;
            continue;
          }
          offset += 1;
          closed = true;
          break;
        }
        value += sql[offset];
        offset += 1;
      }
      tokens.push({ type: "identifier", value, start, end: offset, quoted: true });
      if (!closed) {
        diagnostics.push({
          start,
          length: offset - start,
          messageText: "Unterminated quoted SQL identifier.",
        });
      }
      continue;
    }

    if (char === "[") {
      const start = offset;
      const end = sql.indexOf("]", offset + 1);
      if (end === -1) {
        diagnostics.push({
          start,
          length: sql.length - start,
          messageText: "Unterminated bracketed SQL identifier.",
        });
        break;
      }
      tokens.push({
        type: "identifier",
        value: sql.slice(offset + 1, end),
        start,
        end: end + 1,
        quoted: true,
      });
      offset = end + 1;
      continue;
    }

    if ((char === ":" || char === "@" || char === "$") && IDENTIFIER_START.test(sql[offset + 1] ?? "")) {
      const start = offset;
      offset += 1;
      while (offset < sql.length && IDENTIFIER_PART.test(sql[offset])) offset += 1;
      tokens.push({ type: "parameter", value: sql.slice(start + 1, offset), start, end: offset });
      continue;
    }

    if (/\d/.test(char) || (char === "." && /\d/.test(next ?? ""))) {
      const start = offset;
      if (char === "0" && (next === "x" || next === "X")) {
        offset += 2;
        while (offset < sql.length && /[0-9A-Fa-f]/.test(sql[offset])) offset += 1;
      } else {
        while (offset < sql.length && /\d/.test(sql[offset])) offset += 1;
        if (sql[offset] === ".") {
          offset += 1;
          while (offset < sql.length && /\d/.test(sql[offset])) offset += 1;
        }
        if (sql[offset] === "e" || sql[offset] === "E") {
          offset += 1;
          if (sql[offset] === "+" || sql[offset] === "-") offset += 1;
          while (offset < sql.length && /\d/.test(sql[offset])) offset += 1;
        }
      }
      tokens.push({ type: "number", value: sql.slice(start, offset), start, end: offset });
      continue;
    }

    if (IDENTIFIER_START.test(char)) {
      const start = offset;
      offset += 1;
      while (offset < sql.length && IDENTIFIER_PART.test(sql[offset])) offset += 1;
      tokens.push({ type: "word", value: sql.slice(start, offset), start, end: offset });
      continue;
    }

    const pair = sql.slice(offset, offset + 2);
    if (MULTI_SYMBOLS.has(pair)) {
      tokens.push({ type: "symbol", value: pair, start: offset, end: offset + 2 });
      offset += 2;
      continue;
    }

    tokens.push({ type: "symbol", value: char, start: offset, end: offset + 1 });
    offset += 1;
  }

  return { tokens, diagnostics };
}

export function keyword(token, value) {
  return token?.type === "word" && token.value.toUpperCase() === value;
}

export function isName(token) {
  return token?.type === "word" || token?.type === "identifier";
}

export function statementTokens(tokens) {
  const statements = [];
  let current = [];
  for (const token of tokens) {
    if (token.value === ";") {
      if (current.length > 0) statements.push(current);
      current = [];
    } else {
      current.push(token);
    }
  }
  if (current.length > 0) statements.push(current);
  return statements;
}

export function rewriteParameters(sql, tokens) {
  let cursor = 0;
  let output = "";
  for (const token of tokens) {
    if (token.type !== "parameter") continue;
    output += sql.slice(cursor, token.start) + "?";
    cursor = token.end;
  }
  return output + sql.slice(cursor);
}

export function parameterNames(tokens) {
  return [...new Set(tokens.filter((token) => token.type === "parameter").map((token) => token.value))];
}

export function splitTopLevel(tokens, separator = ",") {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < tokens.length; index += 1) {
    const value = tokens[index].value;
    if (value === "(") depth += 1;
    else if (value === ")") depth -= 1;
    else if (value === separator && depth === 0) {
      parts.push(tokens.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(tokens.slice(start));
  return parts.filter((part) => part.length > 0);
}

export function findTopLevel(tokens, value, from = 0) {
  let depth = 0;
  for (let index = from; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.value === "(") depth += 1;
    else if (token.value === ")") depth -= 1;
    else if (depth === 0 && keyword(token, value)) return index;
  }
  return -1;
}

export function findTopLevelSymbol(tokens, value, from = 0) {
  let depth = 0;
  for (let index = from; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.value === "(") depth += 1;
    else if (token.value === ")") depth -= 1;
    else if (depth === 0 && token.value === value) return index;
  }
  return -1;
}

export function withoutParentheses(tokens) {
  let current = tokens;
  while (current.length >= 2 && current[0].value === "(" && current[current.length - 1].value === ")") {
    let depth = 0;
    let wraps = true;
    for (let index = 0; index < current.length; index += 1) {
      if (current[index].value === "(") depth += 1;
      else if (current[index].value === ")") depth -= 1;
      if (depth === 0 && index < current.length - 1) {
        wraps = false;
        break;
      }
    }
    if (!wraps) break;
    current = current.slice(1, -1);
  }
  return current;
}

export function projection(tokens) {
  const returning = findTopLevel(tokens, "RETURNING");
  if (returning !== -1) return tokens.slice(returning + 1);

  const select = findTopLevel(tokens, "SELECT");
  if (select === -1) return [];
  const from = findTopLevel(tokens, "FROM", select + 1);
  const end = from === -1 ? tokens.length : from;
  const expressions = tokens.slice(select + 1, end);
  if (keyword(expressions[0], "DISTINCT") || keyword(expressions[0], "ALL")) expressions.shift();
  return expressions;
}

export function expressionAlias(tokens) {
  if (tokens.length >= 2 && keyword(tokens[tokens.length - 2], "AS") && isName(tokens[tokens.length - 1])) {
    return { expression: tokens.slice(0, -2), alias: tokens[tokens.length - 1].value };
  }

  const last = tokens[tokens.length - 1];
  if (tokens.length > 1 && isName(last) && tokens[tokens.length - 2].value !== ".") {
    return { expression: tokens.slice(0, -1), alias: last.value };
  }

  return { expression: tokens, alias: undefined };
}

export function columnReference(tokens) {
  const names = [];
  for (const token of tokens) {
    if (isName(token)) names.push(token.value);
    else if (token.value !== ".") return undefined;
  }
  if (names.length === 0 || names.length > 3) return undefined;
  return { qualifier: names.length > 1 ? names[names.length - 2] : undefined, name: names.at(-1) };
}

export function positionAt(source, offset) {
  const prefix = source.slice(0, offset);
  const line = (prefix.match(/\n/g)?.length ?? 0) + 1;
  const column = offset - prefix.lastIndexOf("\n");
  return { line, column };
}

const ALLOWED_TYPES = new Set([
  "null",
  "string",
  "number",
  "boolean",
  "bigint",
  "ArrayBuffer",
  "Uint8Array",
  "Date",
  "unknown",
  "Value",
  "SqlValue",
]);

export function parseDirectives(source) {
  const directives = { params: new Map(), columns: new Map() };
  const diagnostics = [];
  const seen = new Set();
  let offset = 0;

  while (offset < source.length) {
    while (offset < source.length && /\s/.test(source[offset])) offset += 1;
    if (!source.startsWith("--", offset)) break;

    const end = source.indexOf("\n", offset + 2);
    const lineEnd = end === -1 ? source.length : end;
    const line = source.slice(offset, lineEnd);
    const match = /^--\s*@kerpa\s+(.+?)\s*$/.exec(line);
    if (match) {
      const parsed = parseDirective(match[1]);
      if (!parsed) {
        diagnostics.push({
          start: offset,
          length: line.length,
          messageText: `Invalid @kerpa directive: ${match[1]}`,
        });
      } else {
        const key = `${parsed.kind}:${parsed.name ?? ""}`;
        if (seen.has(key)) {
          diagnostics.push({
            start: offset,
            length: line.length,
            messageText: `Duplicate @kerpa directive for ${key}.`,
          });
        } else {
          seen.add(key);
          if (parsed.kind === "cardinality") directives.cardinality = parsed.value;
          else {
            const target = parsed.kind === "param" ? directives.params : directives.columns;
            target.set(parsed.name, parsed.value);
          }
        }
      }
    }
    offset = end === -1 ? source.length : end + 1;
  }

  return { directives, diagnostics };
}

function parseDirective(text) {
  const match = /^(cardinality|param|column):?([^=]*)=(.+)$/.exec(text.trim());
  if (!match) return undefined;
  const kind = match[1];
  const name = match[2].trim();
  const value = match[3].trim();

  if (kind === "cardinality") {
    if (name || !["many", "one", "maybeOne", "exec"].includes(value)) return undefined;
    return { kind, value };
  }

  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return undefined;
  const type = normaliseType(value);
  if (!type) return undefined;
  return { kind, name, value: type };
}

export function normaliseType(value) {
  const parts = value.split("|").map((part) => part.trim());
  if (parts.some((part) => !ALLOWED_TYPES.has(part))) return undefined;
  return [...new Set(parts)].join(" | ");
}
