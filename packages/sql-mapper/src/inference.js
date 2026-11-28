import { Affinity } from "@kerpa/schema";

import {
  columnReference,
  expressionAlias,
  findTopLevel,
  findTopLevelSymbol,
  isName,
  keyword,
  projection,
  splitTopLevel,
  withoutParentheses,
} from "./sql.js";

const SQL_VALUE = "null | string | number | ArrayBuffer | boolean | bigint | Uint8Array | Date";
const VALUE = "null | string | number | ArrayBuffer";
const COMPARISONS = new Set(["=", "==", "!=", "<>", "<", ">", "<=", ">=", "LIKE", "GLOB", "MATCH", "IS"]);
const RESERVED_ALIASES = new Set([
  "WHERE",
  "GROUP",
  "ORDER",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "JOIN",
  "LEFT",
  "RIGHT",
  "FULL",
  "INNER",
  "CROSS",
  "ON",
  "USING",
  "SET",
  "VALUES",
  "RETURNING",
  "UNION",
  "EXCEPT",
  "INTERSECT",
]);

export function inferQuery(tokens, metadata, context, source, directives) {
  const diagnostics = [];
  const aliases = collectAliases(tokens);
  const outerJoin = hasOuterJoin(tokens);
  const expressions = splitTopLevel(projection(tokens)).map(expressionAlias);
  const canPairExpressions =
    expressions.length === metadata.length && expressions.every((item) => !item.expression.some((token) => token.value === "*"));
  const columns = [];
  const names = new Set();

  for (let index = 0; index < metadata.length; index += 1) {
    const meta = metadata[index];
    const expression = canPairExpressions ? expressions[index]?.expression : undefined;
    const start = expression?.[0]?.start ?? 0;
    const duplicateKey = meta.name.toLowerCase();
    if (names.has(duplicateKey)) {
      diagnostics.push({
        start,
        length: Math.max(1, meta.name.length),
        code: 2003,
        messageText: `Duplicate result column "${meta.name}". Give every output column a unique alias.`,
      });
    }
    names.add(duplicateKey);

    const origin = meta.table && meta.column ? context?.column(meta.table, meta.column) : undefined;
    let inferred;
    if (origin) {
      inferred = { type: columnType(origin, outerJoin), fallback: false };
    } else if (expression) {
      inferred = inferExpression(expression, aliases, context, outerJoin);
    } else {
      inferred = { type: VALUE, fallback: true };
    }

    const override = directives.columns.get(meta.name);
    if (override) inferred = { type: override, fallback: false };
    else if (inferred.fallback) {
      diagnostics.push({
        start,
        length: Math.max(1, meta.name.length),
        severity: "warning",
        messageText: `Cannot infer the type of result column "${meta.name}"; using ${VALUE}. Add -- @kerpa column:${meta.name}=<type> to override it.`,
      });
    }

    columns.push({ name: meta.name, type: inferred.type, start });
  }

  const paramTypes = new Map();
  const paramTokens = new Map();
  for (const token of tokens) {
    if (token.type !== "parameter") continue;
    if (!paramTokens.has(token.value)) paramTokens.set(token.value, token);
  }

  for (const token of tokens) {
    if (token.type !== "parameter") continue;
    inferParameter(token, tokens, aliases, context, paramTypes);
  }
  inferInsertParameters(tokens, aliases, context, paramTypes);

  for (const [name, token] of paramTokens) {
    const override = directives.params.get(name);
    if (override) {
      paramTypes.set(name, override);
    } else if (!paramTypes.has(name)) {
      paramTypes.set(name, SQL_VALUE);
      diagnostics.push({
        start: token.start,
        length: token.end - token.start,
        severity: "warning",
        messageText: `Cannot infer the type of parameter "${name}"; using SqlValue. Add -- @kerpa param:${name}=<type> to override it.`,
      });
    }
  }

  return { columns, paramTypes, diagnostics };
}

function collectAliases(tokens) {
  const aliases = new Map();
  for (let index = 0; index < tokens.length; index += 1) {
    if (!["FROM", "JOIN", "UPDATE", "INTO"].some((word) => keyword(tokens[index], word))) continue;
    const reference = readTableReference(tokens, index + 1);
    if (!reference) continue;
    aliases.set(reference.table.toLowerCase(), reference.table);
    if (reference.alias) aliases.set(reference.alias.toLowerCase(), reference.table);
    index = reference.end - 1;
  }
  return aliases;
}

function readTableReference(tokens, start) {
  let index = start;
  if (!isName(tokens[index])) return undefined;
  let table = tokens[index].value;
  index += 1;
  while (tokens[index]?.value === "." && isName(tokens[index + 1])) {
    table = tokens[index + 1].value;
    index += 2;
  }

  let alias;
  if (keyword(tokens[index], "AS") && isName(tokens[index + 1])) {
    alias = tokens[index + 1].value;
    index += 2;
  } else if (isName(tokens[index]) && !RESERVED_ALIASES.has(tokens[index].value.toUpperCase())) {
    alias = tokens[index].value;
    index += 1;
  }

  return { table, alias, end: index };
}

function hasOuterJoin(tokens) {
  return tokens.some((token, index) => {
    if (!["LEFT", "RIGHT", "FULL"].includes(token.value.toUpperCase())) return false;
    return keyword(tokens[index + 1], "OUTER") ? keyword(tokens[index + 2], "JOIN") : keyword(tokens[index + 1], "JOIN");
  });
}

function columnType(column, forceNullable) {
  const affinity = Affinity.of(column.type);
  const base = {
    integer: "number",
    real: "number",
    numeric: "number",
    text: "string",
    blob: "ArrayBuffer",
    any: "unknown",
  }[affinity];
  return column.nullable || forceNullable ? unionTypes([base, "null"]) : base;
}

function inferParameter(token, tokens, aliases, context, types) {
  const index = tokens.indexOf(token);
  const cast = castType(tokens, index);
  if (cast) {
    addType(types, token.value, cast);
    return;
  }

  if (keyword(tokens[index - 1], "LIMIT") || keyword(tokens[index - 1], "OFFSET")) {
    addType(types, token.value, "number");
    return;
  }

  const left = readColumnBefore(tokens, index - 1);
  if (left && isComparisonBefore(tokens, left.end, index)) {
    addType(types, token.value, resolvedColumnType(left.reference, aliases, context));
    return;
  }

  const right = readColumnAfter(tokens, index + 1);
  if (right && isComparisonAfter(tokens, index, right.start)) {
    addType(types, token.value, resolvedColumnType(right.reference, aliases, context));
    return;
  }

  if (keyword(tokens[index - 1], "BETWEEN")) {
    const column = readColumnBefore(tokens, index - 2);
    if (column) addType(types, token.value, resolvedColumnType(column.reference, aliases, context));
  }
}

function isComparisonBefore(tokens, columnEnd, parameterIndex) {
  const operator = tokens[columnEnd];
  if (!operator) return false;
  if (COMPARISONS.has(operator.value.toUpperCase())) return parameterIndex === columnEnd + 1;
  if (keyword(operator, "NOT") && parameterIndex === columnEnd + 2) {
    return ["IN", "LIKE", "GLOB", "MATCH", "BETWEEN"].includes(tokens[columnEnd + 1].value.toUpperCase());
  }
  if (keyword(operator, "IN") && parameterIndex === columnEnd + 2 && tokens[columnEnd + 1].value === "(") return true;
  return false;
}

function isComparisonAfter(tokens, parameterIndex, columnStart) {
  const operator = tokens[parameterIndex + 1];
  if (!operator) return false;
  if (COMPARISONS.has(operator.value.toUpperCase())) return columnStart === parameterIndex + 2;
  if (keyword(operator, "NOT") && columnStart === parameterIndex + 3) {
    return ["IN", "LIKE", "GLOB", "MATCH", "BETWEEN"].includes(tokens[parameterIndex + 2].value.toUpperCase());
  }
  return false;
}

function readColumnBefore(tokens, end) {
  if (!isName(tokens[end - 1])) return undefined;
  let start = end - 1;
  if (start >= 2 && tokens[start - 1].value === "." && isName(tokens[start - 2])) {
    start -= 2;
    if (start >= 2 && tokens[start - 1].value === "." && isName(tokens[start - 2])) start -= 2;
  }
  const reference = columnReference(tokens.slice(start, end));
  return reference ? { reference, start, end } : undefined;
}

function readColumnAfter(tokens, start) {
  if (!isName(tokens[start])) return undefined;
  let end = start + 1;
  if (tokens[end]?.value === "." && isName(tokens[end + 1])) {
    end += 2;
    if (tokens[end]?.value === "." && isName(tokens[end + 1])) end += 2;
  }
  const reference = columnReference(tokens.slice(start, end));
  return reference ? { reference, start, end } : undefined;
}

function resolvedColumnType(reference, aliases, context) {
  if (!context) return SQL_VALUE;
  if (reference.qualifier) {
    const table = aliases.get(reference.qualifier.toLowerCase());
    const column = table ? context.column(table, reference.name) : undefined;
    return column ? columnType(column, false) : SQL_VALUE;
  }
  const matches = context.columnNames(reference.name);
  return matches.length === 1 ? columnType(matches[0].column, false) : SQL_VALUE;
}

function castType(tokens, parameterIndex) {
  let open = parameterIndex - 1;
  while (open >= 0 && tokens[open].value !== "(") open -= 1;
  if (open < 1 || !keyword(tokens[open - 1], "CAST")) return undefined;
  const as = tokens.findIndex((token, index) => index > open && keyword(token, "AS"));
  if (as === -1) return undefined;
  const type = tokens
    .slice(as + 1)
    .filter((token) => token.value !== ")")
    .map((token) => token.value)
    .join(" ");
  return declaredType(type, true);
}

function inferInsertParameters(tokens, aliases, context, types) {
  const into = findTopLevel(tokens, "INTO");
  if (into === -1) return;
  const reference = readTableReference(tokens, into + 1);
  if (!reference || tokens[reference.end]?.value !== "(") return;
  const table = aliases.get(reference.table.toLowerCase()) ?? reference.table;
  const close = tokens.findIndex((token, index) => index > reference.end && token.value === ")");
  if (close === -1) return;
  const columns = splitTopLevel(tokens.slice(reference.end + 1, close)).map((part) => part[0]?.value);
  const values = findTopLevel(tokens, "VALUES", close + 1);
  if (values === -1 || tokens[values + 1]?.value !== "(") return;
  const valuesClose = tokens.findIndex((token, index) => index > values + 1 && token.value === ")");
  if (valuesClose === -1) return;
  const args = splitTopLevel(tokens.slice(values + 2, valuesClose));

  for (let index = 0; index < Math.min(columns.length, args.length); index += 1) {
    const arg = args[index];
    const parameter = arg.find((token) => token.type === "parameter");
    const column = context?.column(table, columns[index]);
    if (parameter && column) addType(types, parameter.value, columnType(column, false));
  }
}

function inferExpression(rawTokens, aliases, context, outerJoin) {
  const tokens = withoutParentheses(rawTokens);
  if (tokens.length === 0) return { type: VALUE, fallback: true };

  const reference = columnReference(tokens);
  if (reference && tokens.every((token) => isName(token) || token.value === ".")) {
    const type = resolvedColumnType(reference, aliases, context);
    return { type, fallback: type === SQL_VALUE };
  }

  if (tokens.length === 1) {
    const token = tokens[0];
    if (token.type === "number") return { type: "number", fallback: false };
    if (token.type === "string") return { type: "string", fallback: false };
    if (keyword(token, "NULL")) return { type: "null", fallback: false };
    if (keyword(token, "TRUE") || keyword(token, "FALSE")) return { type: "number", fallback: false };
  }

  if (keyword(tokens[0], "CAST") && tokens[1]?.value === "(") {
    const as = tokens.findIndex((token) => keyword(token, "AS"));
    if (as !== -1) {
      const declared = tokens
        .slice(as + 1)
        .filter((token) => token.value !== ")")
        .map((token) => token.value)
        .join(" ");
      const operand = inferExpression(tokens.slice(2, as), aliases, context, outerJoin);
      return { type: declaredType(declared, operand.type.includes("null")), fallback: false };
    }
  }

  if (isName(tokens[0]) && tokens[1]?.value === "(") {
    const name = tokens[0].value.toUpperCase();
    const close = matchingParen(tokens, 1);
    if (close !== -1) {
      const args = splitTopLevel(tokens.slice(2, close)).map((arg) => inferExpression(arg, aliases, context, outerJoin));
      if (name === "COUNT") return { type: "number", fallback: false };
      if (name === "TOTAL") return { type: "number", fallback: false };
      if (name === "SUM" || name === "AVG") return { type: "number | null", fallback: false };
      if (name === "MIN" || name === "MAX") {
        return { type: unionTypes([args[0]?.type ?? VALUE, "null"]), fallback: args[0]?.fallback ?? true };
      }
      if (name === "COALESCE") {
        const nonNull = args.map((arg) => arg.type).filter((type) => !type.split("|").map((part) => part.trim()).includes("null"));
        return { type: nonNull.length ? unionTypes(nonNull) : "null", fallback: nonNull.length === 0 };
      }
      if (name === "IFNULL") {
        const types = args.map((arg) => arg.type);
        return { type: unionTypes(types), fallback: args.some((arg) => arg.fallback) };
      }
      if (["LOWER", "UPPER", "TRIM", "LTRIM", "RTRIM", "SUBSTR", "SUBSTRING", "REPLACE", "PRINTF", "QUOTE", "UNICODE"].includes(name)) {
        return { type: "string | null", fallback: args.some((arg) => arg.fallback) };
      }
      if (["LENGTH", "ABS", "ROUND"].includes(name)) return { type: "number | null", fallback: false };
      if (["DATE", "TIME", "DATETIME", "JULIANDAY", "STRFTIME"].includes(name)) {
        return { type: "string | null", fallback: false };
      }
      if (["TYPEOF", "HEX"].includes(name)) return { type: "string", fallback: false };
      if (keyword(tokens[0], "EXISTS")) return { type: "number", fallback: false };
    }
  }

  if (tokens.some((token) => ["+", "-", "*", "/", "%"].includes(token.value))) {
    return { type: "number | null", fallback: false };
  }

  return { type: VALUE, fallback: true };
}

function declaredType(type, nullable) {
  const affinity = Affinity.of(type);
  const base = {
    integer: "number",
    real: "number",
    numeric: "number",
    text: "string",
    blob: "ArrayBuffer",
    any: "unknown",
  }[affinity];
  return nullable ? unionTypes([base, "null"]) : base;
}

function matchingParen(tokens, open) {
  let depth = 0;
  for (let index = open; index < tokens.length; index += 1) {
    if (tokens[index].value === "(") depth += 1;
    else if (tokens[index].value === ")") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function addType(types, name, type) {
  const previous = types.get(name);
  if (!previous || previous === type) {
    types.set(name, type);
  } else {
    types.set(name, SQL_VALUE);
  }
}

function unionTypes(types) {
  const parts = [...new Set(types.flatMap((type) => type.split("|").map((part) => part.trim())))];
  if (parts.length === 1) return parts[0];
  return parts.join(" | ");
}
