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
const COMPARISONS = new Set([
  "=",
  "==",
  "!=",
  "<>",
  "<",
  ">",
  "<=",
  ">=",
  "LIKE",
  "GLOB",
  "MATCH",
  "IS",
]);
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

export function inferQuery(tokens, metadata, context, source, directives, ast) {
  return ast
    ? inferAstQuery(ast, tokens, metadata, context, directives)
    : inferTokenQuery(tokens, metadata, context, source, directives);
}

function inferTokenQuery(tokens, metadata, context, source, directives) {
  const diagnostics = [];
  const aliases = collectAliases(tokens);
  const outerJoin = hasOuterJoin(tokens);
  const expressions = splitTopLevel(projection(tokens)).map(expressionAlias);
  const canPairExpressions =
    expressions.length === metadata.length &&
    expressions.every((item) => !item.expression.some((token) => token.value === "*"));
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
        messageText: `Cannot infer the type of result column "${meta.name}"; using ${inferred.type}. Add -- @kerpa column:${meta.name}=<type> to override it.`,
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
    return keyword(tokens[index + 1], "OUTER")
      ? keyword(tokens[index + 2], "JOIN")
      : keyword(tokens[index + 1], "JOIN");
  });
}

function columnType(column, forceNullable) {
  const affinity = column.affinity ?? Affinity.of(column.type);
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
    const type = resolvedColumnType(left.reference, aliases, context);
    if (type !== SQL_VALUE) addType(types, token.value, type);
    return;
  }

  const right = readColumnAfter(tokens, index + 1);
  if (right && isComparisonAfter(tokens, index, right.start)) {
    const type = resolvedColumnType(right.reference, aliases, context);
    if (type !== SQL_VALUE) addType(types, token.value, type);
    return;
  }

  if (keyword(tokens[index - 1], "BETWEEN")) {
    const column = readColumnBefore(tokens, index - 2);
    if (column) {
      const type = resolvedColumnType(column.reference, aliases, context);
      if (type !== SQL_VALUE) addType(types, token.value, type);
    }
  }
}

function isComparisonBefore(tokens, columnEnd, parameterIndex) {
  const operator = tokens[columnEnd];
  if (!operator) return false;
  if (COMPARISONS.has(operator.value.toUpperCase())) return parameterIndex === columnEnd + 1;
  if (keyword(operator, "NOT") && parameterIndex === columnEnd + 2) {
    return ["IN", "LIKE", "GLOB", "MATCH", "BETWEEN"].includes(
      tokens[columnEnd + 1].value.toUpperCase(),
    );
  }
  if (
    keyword(operator, "IN") &&
    parameterIndex === columnEnd + 2 &&
    tokens[columnEnd + 1].value === "("
  )
    return true;
  return false;
}

function isComparisonAfter(tokens, parameterIndex, columnStart) {
  const operator = tokens[parameterIndex + 1];
  if (!operator) return false;
  if (COMPARISONS.has(operator.value.toUpperCase())) return columnStart === parameterIndex + 2;
  if (keyword(operator, "NOT") && columnStart === parameterIndex + 3) {
    return ["IN", "LIKE", "GLOB", "MATCH", "BETWEEN"].includes(
      tokens[parameterIndex + 2].value.toUpperCase(),
    );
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
  const columns = splitTopLevel(tokens.slice(reference.end + 1, close)).map(
    (part) => part[0]?.value,
  );
  const mapArguments = (args) => {
    for (let index = 0; index < Math.min(columns.length, args.length); index += 1) {
      const arg = args[index];
      const parameter = arg.find((token) => token.type === "parameter");
      const column = context?.column(table, columns[index]);
      if (parameter && column) addType(types, parameter.value, columnType(column, false));
    }
  };

  const values = findTopLevel(tokens, "VALUES", close + 1);
  if (values !== -1) {
    if (tokens[values + 1]?.value !== "(") return;
    const valuesClose = tokens.findIndex(
      (token, index) => index > values + 1 && token.value === ")",
    );
    if (valuesClose === -1) return;
    mapArguments(splitTopLevel(tokens.slice(values + 2, valuesClose)));
    return;
  }

  const select = findTopLevel(tokens, "SELECT", close + 1);
  if (select === -1) return;
  const from = findTopLevel(tokens, "FROM", select + 1);
  const returning = findTopLevel(tokens, "RETURNING", select + 1);
  const end =
    [from, returning].filter((index) => index !== -1).sort((left, right) => left - right)[0] ??
    tokens.length;
  const selected = tokens.slice(select + 1, end);
  if (keyword(selected[0], "DISTINCT") || keyword(selected[0], "ALL")) selected.shift();
  mapArguments(splitTopLevel(selected));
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
    if (keyword(token, "TRUE") || keyword(token, "FALSE"))
      return { type: "number", fallback: false };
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
      const args = splitTopLevel(tokens.slice(2, close)).map((arg) =>
        inferExpression(arg, aliases, context, outerJoin),
      );
      if (name === "COUNT") return { type: "number", fallback: false };
      if (name === "TOTAL") return { type: "number", fallback: false };
      if (name === "SUM" || name === "AVG") return { type: "number | null", fallback: false };
      if (name === "MIN" || name === "MAX") {
        return {
          type: unionTypes([args[0]?.type ?? VALUE, "null"]),
          fallback: args[0]?.fallback ?? true,
        };
      }
      if (name === "COALESCE") {
        const nonNull = args
          .map((arg) => arg.type)
          .filter(
            (type) =>
              !type
                .split("|")
                .map((part) => part.trim())
                .includes("null"),
          );
        return {
          type: nonNull.length ? unionTypes(nonNull) : "null",
          fallback: nonNull.length === 0,
        };
      }
      if (name === "IFNULL") {
        const types = args.map((arg) => arg.type);
        return { type: unionTypes(types), fallback: args.some((arg) => arg.fallback) };
      }
      if (
        [
          "LOWER",
          "UPPER",
          "TRIM",
          "LTRIM",
          "RTRIM",
          "SUBSTR",
          "SUBSTRING",
          "REPLACE",
          "PRINTF",
          "QUOTE",
          "UNICODE",
        ].includes(name)
      ) {
        return { type: "string | null", fallback: args.some((arg) => arg.fallback) };
      }
      if (["LENGTH", "ABS", "ROUND"].includes(name))
        return { type: "number | null", fallback: false };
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

function inferAstQuery(ast, tokens, metadata, context, directives) {
  const diagnostics = [];
  const environment = buildAstEnvironment(ast, context);
  const expressions = astProjection(ast);
  const setShape = ast?._next ? inferAstSelectShape(ast, environment.scope, context) : [];
  const tokenExpressions = splitTopLevel(projection(tokens)).map(expressionAlias);
  const canPairExpressions =
    expressions.length === metadata.length &&
    expressions.every((column) => !isAstStar(astExpression(column)));
  const columns = [];
  const names = new Set();

  for (let index = 0; index < metadata.length; index += 1) {
    const meta = metadata[index];
    const expression = canPairExpressions ? astExpression(expressions[index]) : undefined;
    const start =
      expressions[index]?.loc?.start ?? tokenExpressions[index]?.expression[0]?.start ?? 0;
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
    if (setShape[index]) {
      inferred = { type: setShape[index].valueType, fallback: setShape[index].fallback };
    } else if (origin) {
      inferred = {
        type: columnType(origin, isAstOriginOuter(environment.scope, meta.table)),
        fallback: false,
      };
    } else if (expression) {
      inferred = inferAstExpression(expression, environment.scope, context);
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
        messageText: `Cannot infer the type of result column "${meta.name}"; using ${inferred.type}. Add -- @kerpa column:${meta.name}=<type> to override it.`,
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

  inferAstStatementParameters(ast, environment, context, paramTypes);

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

function astProjection(ast) {
  if (ast?.type === "select") return Array.isArray(ast.columns) ? ast.columns : [];
  const returning = ast?.returning?.columns;
  return Array.isArray(returning) ? returning : [];
}

function astExpression(column) {
  return column?.expr ?? column;
}

function astName(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(astName).join(".");
  if (!value || typeof value !== "object") return undefined;
  if (value.type === "column_ref") return astName(value.column);
  if (value.value !== undefined && value.value !== null) return String(value.value);
  if (value.name !== undefined) return astName(value.name);
  return undefined;
}

function astOutputName(column, expression) {
  const alias = astName(column?.as);
  if (alias) return alias;
  if (expression?.type === "column_ref") return astName(expression.column);
  return astFunctionName(expression);
}

function astFunctionName(expression) {
  const name = expression?.name;
  if (typeof name === "string") return name;
  if (Array.isArray(name?.name)) return name.name.map(astName).join(".");
  return undefined;
}

function isAstStar(expression) {
  if (expression?.type === "star") return true;
  return expression?.type === "column_ref" && astName(expression.column) === "*";
}

function buildAstEnvironment(ast, context, parent) {
  const ctes = new Map(parent?.ctes ?? []);
  const cteQueries = [];
  for (const cte of ast?.with ?? []) {
    const name = astName(cte.name);
    const select = cte.stmt?.ast;
    if (!name || !select) continue;
    const scope = createAstScope(select, context, ctes, parent?.scope);
    const shape = inferAstSelectShape(select, scope, context);
    const declared = Array.isArray(cte.columns) ? cte.columns.map(astName) : [];
    const columns = shape.map((column, index) => ({
      name: declared[index] ?? column.name,
      valueType: column.valueType,
      fallback: column.fallback,
    }));
    ctes.set(name.toLowerCase(), { name, columns });
    cteQueries.push({
      ast: select,
      environment: { scope, ctes: new Map(ctes), cteQueries: [] },
    });
  }
  return {
    scope: createAstScope(ast, context, ctes, parent?.scope),
    ctes,
    cteQueries,
  };
}

function createAstScope(ast, context, ctes, parent) {
  const scope = { aliases: new Map(), references: [], parent, ctes };
  for (const reference of statementSources(ast)) addAstReference(scope, reference, context, ctes);
  return scope;
}

function statementSources(ast) {
  if (ast?.type === "select") return normaliseAstReferences(ast.from);
  if (ast?.type === "update") return normaliseAstReferences(ast.table);
  if (ast?.type === "delete")
    return ast.from?.length ? normaliseAstReferences(ast.from) : normaliseAstReferences(ast.table);
  if (ast?.type === "insert") return normaliseAstReferences(ast.table);
  return [];
}

function normaliseAstReferences(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function addAstReference(scope, reference, context, ctes) {
  if (!reference || reference.type === "dual") return;
  if (reference.expr?.ast) {
    const environment = buildAstEnvironment(reference.expr.ast, context, { scope, ctes });
    const columns = inferAstSelectShape(reference.expr.ast, environment.scope, context);
    const alias = astName(reference.as);
    if (!alias) return;
    const entry = { kind: "columns", name: alias, columns, outer: false };
    scope.aliases.set(alias.toLowerCase(), entry);
    scope.references.push(entry);
    return;
  }

  const table = astName(reference.table);
  if (!table) return;
  const cte = ctes.get(table.toLowerCase());
  const alias = astName(reference.as) ?? table;
  const outer = ["LEFT", "RIGHT", "FULL"].some((word) =>
    String(reference.join ?? "")
      .toUpperCase()
      .includes(word),
  );
  const entry = cte
    ? { kind: "columns", name: alias, columns: cte.columns, outer }
    : { kind: "table", name: alias, table, outer };
  scope.aliases.set(alias.toLowerCase(), entry);
  if (!reference.as) scope.aliases.set(table.toLowerCase(), entry);
  scope.references.push(entry);
}

function isAstOriginOuter(scope, table) {
  const name = String(table).toLowerCase();
  let current = scope;
  while (current) {
    const matches = current.references.filter(
      (reference) => reference.kind === "table" && reference.table.toLowerCase() === name,
    );
    if (matches.length > 0) return matches.some((reference) => reference.outer);
    current = current.parent;
  }
  return false;
}

function inferAstSelectShape(select, scope, context) {
  const shape = [];
  for (const column of astProjection(select)) {
    const expression = astExpression(column);
    if (isAstStar(expression)) {
      const references =
        expression.type === "column_ref" && expression.table
          ? [scope.aliases.get(String(expression.table).toLowerCase())].filter(Boolean)
          : scope.references;
      for (const reference of references) shape.push(...astReferenceColumns(reference, context));
      continue;
    }
    const inferred = inferAstExpression(expression, scope, context);
    shape.push({
      name: astOutputName(column, expression),
      valueType: inferred.type,
      fallback: inferred.fallback,
    });
  }

  if (select?._next) {
    const environment = buildAstEnvironment(select._next, context, { ctes: scope.ctes });
    const next = inferAstSelectShape(select._next, environment.scope, context);
    for (let index = 0; index < shape.length; index += 1) {
      const other = next[index];
      shape[index] = {
        name: shape[index].name,
        valueType: other ? unionTypes([shape[index].valueType, other.valueType]) : SQL_VALUE,
        fallback: shape[index].fallback || !other || other.fallback,
      };
    }
  }

  return shape;
}

function astReferenceColumns(reference, context) {
  if (!reference) return [];
  if (reference.kind === "columns") return reference.columns.map((column) => ({ ...column }));
  const columns = context?.tables?.get(reference.table.toLowerCase());
  if (!columns) return [];
  return [...columns.values()].map((column) => ({
    name: column.name,
    valueType: columnType(column, reference.outer),
    fallback: false,
  }));
}

function findAstReferenceColumn(reference, name, context) {
  if (!reference || !name) return undefined;
  if (reference.kind === "columns") {
    const column = reference.columns.find((item) => item.name.toLowerCase() === name.toLowerCase());
    return column ? { valueType: column.valueType, fallback: column.fallback } : undefined;
  }
  const column = context?.column(reference.table, name);
  return column ? { column } : undefined;
}

function resolveAstColumn(reference, scope, context) {
  const name = astName(reference?.column);
  if (!name || name === "*") return { type: SQL_VALUE, fallback: true };
  const qualifier = reference.table ? String(reference.table).toLowerCase() : undefined;
  let current = scope;
  while (current) {
    if (qualifier) {
      const source = current.aliases.get(qualifier);
      const found = findAstReferenceColumn(source, name, context);
      if (found) {
        const type = found.valueType ?? columnType(found.column, false);
        return {
          type: source.outer ? unionTypes([type, "null"]) : type,
          fallback: found.fallback ?? false,
        };
      }
    } else {
      const matches = current.references
        .map((source) => findAstReferenceColumn(source, name, context))
        .filter(Boolean);
      if (matches.length === 1) {
        const index = current.references.findIndex((source) =>
          findAstReferenceColumn(source, name, context),
        );
        const source = current.references[index];
        const found = matches[0];
        const type = found.valueType ?? columnType(found.column, false);
        return {
          type: source.outer ? unionTypes([type, "null"]) : type,
          fallback: found.fallback ?? false,
        };
      }
      if (matches.length > 1) return { type: SQL_VALUE, fallback: true };
    }
    current = current.parent;
  }

  if (!qualifier && context) {
    const matches = context.columnNames(name);
    if (matches.length === 1)
      return { type: columnType(matches[0].column, false), fallback: false };
  }
  return { type: SQL_VALUE, fallback: true };
}

function inferAstExpression(node, scope, context) {
  if (!node) return { type: VALUE, fallback: true };
  if (node.type === "expr" && node.expr) return inferAstExpression(node.expr, scope, context);

  if (node.type === "column_ref") return resolveAstColumn(node, scope, context);
  if (["number", "bigint"].includes(node.type)) return { type: "number", fallback: false };
  if (
    ["single_quote_string", "double_quote_string", "natural_string", "regex_string"].includes(
      node.type,
    )
  ) {
    return { type: "string", fallback: false };
  }
  if (["boolean", "bool"].includes(node.type)) return { type: "number", fallback: false };
  if (node.type === "null") return { type: "null", fallback: false };
  if (node.type === "cast") {
    const operand = inferAstExpression(node.expr, scope, context);
    const declared = (node.target ?? []).map((target) => target.dataType).join(" ");
    return { type: declaredType(declared, operand.type.includes("null")), fallback: false };
  }
  if (node.type === "binary_expr") return inferAstBinary(node, scope, context);
  if (node.type === "aggr_func" || node.type === "function")
    return inferAstFunction(node, scope, context);
  if (node.type === "case") {
    const results = (node.args ?? [])
      .filter((arg) => arg.result)
      .map((arg) => inferAstExpression(arg.result, scope, context));
    const hasElse = (node.args ?? []).some((arg) => arg.type === "else");
    const types = results.map((result) => result.type);
    if (!hasElse) types.push("null");
    return {
      type: types.length ? unionTypes(types) : "null",
      fallback: results.some((result) => result.fallback),
    };
  }
  if (node.ast) {
    const environment = buildAstEnvironment(node.ast, context, { scope, ctes: scope.ctes });
    const shape = inferAstSelectShape(node.ast, environment.scope, context);
    const first = shape[0];
    return first
      ? { type: unionTypes([first.valueType, "null"]), fallback: first.fallback }
      : { type: VALUE, fallback: true };
  }
  if (node.type === "collate") {
    const operand = inferAstExpression(node.expr ?? node.argument, scope, context);
    return { type: unionTypes([operand.type, "null"]), fallback: operand.fallback };
  }
  if (node.type === "unary_expr") {
    const operand = inferAstExpression(node.expr ?? node.argument, scope, context);
    return { type: "number | null", fallback: operand.fallback };
  }

  return { type: VALUE, fallback: true };
}

function inferAstBinary(node, scope, context) {
  const operator = String(node.operator ?? "").toUpperCase();
  if (
    [
      "=",
      "==",
      "!=",
      "<>",
      "<",
      ">",
      "<=",
      ">=",
      "LIKE",
      "GLOB",
      "MATCH",
      "IS",
      "IS NOT",
      "IN",
      "NOT IN",
      "BETWEEN",
      "NOT BETWEEN",
      "AND",
      "OR",
    ].includes(operator)
  ) {
    return { type: "number | null", fallback: false };
  }
  if (operator === "||" || operator === "->") return { type: "string | null", fallback: false };
  if (["+", "-", "*", "/", "%"].includes(operator))
    return { type: "number | null", fallback: false };
  return { type: VALUE, fallback: true };
}

function inferAstFunction(node, scope, context) {
  const name = String(astFunctionName(node) ?? "").toUpperCase();
  const args = astFunctionArgs(node).map((arg) => inferAstExpression(arg, scope, context));
  const first = args[0] ?? { type: VALUE, fallback: true };

  if (
    name === "COUNT" ||
    name === "TOTAL" ||
    ["ROW_NUMBER", "RANK", "DENSE_RANK", "PERCENT_RANK", "CUME_DIST", "NTILE"].includes(name)
  ) {
    return { type: "number", fallback: false };
  }
  if (name === "SUM" || name === "AVG") return { type: "number | null", fallback: false };
  if (name === "MIN" || name === "MAX") {
    return { type: unionTypes([first.type, "null"]), fallback: first.fallback };
  }
  if (name === "GROUP_CONCAT")
    return { type: "string | null", fallback: args.some((arg) => arg.fallback) };
  if (name === "COALESCE") {
    const nonNull = args
      .flatMap((arg) =>
        withoutNullType(arg.type)
          .split("|")
          .map((part) => part.trim()),
      )
      .filter(Boolean);
    return {
      type: nonNull.length ? unionTypes(nonNull) : "null",
      fallback: args.some((arg) => arg.fallback),
    };
  }
  if (name === "IFNULL") {
    return {
      type: args.length ? unionTypes(args.map((arg) => arg.type)) : "null",
      fallback: args.some((arg) => arg.fallback),
    };
  }
  if (name === "IF" || name === "IIF") {
    const branches = args.slice(1);
    return {
      type: branches.length ? unionTypes(branches.map((arg) => arg.type)) : "null",
      fallback: branches.some((arg) => arg.fallback),
    };
  }
  if (name === "NULLIF") {
    return {
      type: args.length ? unionTypes([...args.map((arg) => arg.type), "null"]) : "null",
      fallback: args.some((arg) => arg.fallback),
    };
  }
  if (
    [
      "LOWER",
      "UPPER",
      "TRIM",
      "LTRIM",
      "RTRIM",
      "SUBSTR",
      "SUBSTRING",
      "REPLACE",
      "PRINTF",
      "FORMAT",
      "QUOTE",
    ].includes(name)
  ) {
    return { type: "string | null", fallback: args.some((arg) => arg.fallback) };
  }
  if (["LENGTH", "ABS", "ROUND", "UNICODE"].includes(name))
    return { type: "number | null", fallback: false };
  if (["DATE", "TIME", "DATETIME", "JULIANDAY", "STRFTIME"].includes(name)) {
    return { type: "string | null", fallback: false };
  }
  if (["TYPEOF", "HEX"].includes(name)) return { type: "string", fallback: false };
  if (name === "EXISTS") return { type: "number", fallback: false };

  return { type: VALUE, fallback: true };
}

function astFunctionArgs(node) {
  if (!node?.args) return [];
  if (Array.isArray(node.args)) return node.args;
  if (node.args.type === "expr_list") return node.args.value;
  if (node.args.expr !== undefined) return [node.args.expr];
  return [];
}

function withoutNullType(type) {
  return (
    type
      .split("|")
      .map((part) => part.trim())
      .filter((part) => part !== "null")
      .join(" | ") || "null"
  );
}

function inferAstStatementParameters(ast, environment, context, types) {
  for (const query of environment.cteQueries) {
    inferAstStatementParameters(query.ast, query.environment, context, types);
  }

  if (ast?.type === "select") {
    inferAstSelectParameters(ast, environment, context, types);
    let next = ast._next;
    let parent = environment;
    while (next) {
      const nextEnvironment = buildAstEnvironment(next, context, parent);
      inferAstSelectParameters(next, nextEnvironment, context, types);
      parent = nextEnvironment;
      next = next._next;
    }
    return;
  }
  if (ast?.type === "insert") {
    inferAstInsertParameters(ast, environment, context, types);
    return;
  }
  if (ast?.type === "update") {
    inferAstUpdateParameters(ast, environment, context, types);
    return;
  }
  if (ast?.type === "delete") {
    inferAstDeleteParameters(ast, environment, context, types);
    return;
  }
  inferAstGenericParameters(ast, environment.scope, context, types);
}

function inferAstSelectParameters(ast, environment, context, types) {
  const scope = environment.scope;
  for (const column of astProjection(ast)) {
    inferAstExpressionParameters(astExpression(column), scope, context, types);
  }
  for (const reference of statementSources(ast)) {
    if (reference.expr?.ast) {
      const child = buildAstEnvironment(reference.expr.ast, context, environment);
      inferAstStatementParameters(reference.expr.ast, child, context, types);
    }
    if (reference.on) inferAstExpressionParameters(reference.on, scope, context, types);
  }
  if (ast.where) inferAstExpressionParameters(ast.where, scope, context, types);
  for (const column of normaliseAstExpressions(ast.groupby?.columns)) {
    inferAstExpressionParameters(column, scope, context, types);
  }
  for (const expression of normaliseAstExpressions(ast.having)) {
    inferAstExpressionParameters(expression, scope, context, types);
  }
  for (const order of ast.orderby ?? []) {
    inferAstExpressionParameters(order.expr, scope, context, types);
  }
  for (const expression of normaliseAstExpressions(ast.qualify)) {
    inferAstExpressionParameters(expression, scope, context, types);
  }
  inferAstLimitParameters(ast.limit, types);
}

function inferAstInsertParameters(ast, environment, context, types) {
  const table = normaliseAstReferences(ast.table)[0];
  const tableName = astName(table?.table);
  const alias = astName(table?.as) ?? tableName;
  const source = alias ? environment.scope.aliases.get(alias.toLowerCase()) : undefined;
  const columns = ast.columns ?? astReferenceColumns(source, context).map((column) => column.name);
  const rows = ast.values?.type === "values" ? (ast.values.values ?? []) : [];

  for (const row of rows) {
    const values = row.value ?? [];
    for (let index = 0; index < Math.min(columns.length, values.length); index += 1) {
      const expression = values[index];
      const found = findAstReferenceColumn(source, columns[index], context);
      if (found && !found.fallback) {
        const type = found.valueType ?? columnType(found.column, false);
        for (const parameter of astDirectParameters(expression))
          addType(types, parameter.value, type);
      }
      inferAstExpressionParameters(expression, environment.scope, context, types);
    }
  }

  if (ast.values?.type === "select") {
    const child = buildAstEnvironment(ast.values, context, environment);
    inferAstStatementParameters(ast.values, child, context, types);
  }
  inferAstReturningParameters(ast, environment.scope, context, types);
}

function inferAstUpdateParameters(ast, environment, context, types) {
  const table = normaliseAstReferences(ast.table)[0];
  const tableName = astName(table?.table);
  const alias = astName(table?.as) ?? tableName;
  const source = alias ? environment.scope.aliases.get(alias.toLowerCase()) : undefined;

  for (const item of ast.set ?? []) {
    const found = findAstReferenceColumn(source, item.column, context);
    if (found && !found.fallback) {
      const type = found.valueType ?? columnType(found.column, false);
      for (const parameter of astDirectParameters(item.value))
        addType(types, parameter.value, type);
    }
    inferAstExpressionParameters(item.value, environment.scope, context, types);
  }
  if (ast.where) inferAstExpressionParameters(ast.where, environment.scope, context, types);
  for (const reference of normaliseAstReferences(ast.from)) {
    if (reference.expr?.ast) {
      const child = buildAstEnvironment(reference.expr.ast, context, environment);
      inferAstStatementParameters(reference.expr.ast, child, context, types);
    }
    if (reference.on) inferAstExpressionParameters(reference.on, environment.scope, context, types);
  }
  for (const order of ast.orderby ?? []) {
    inferAstExpressionParameters(order.expr, environment.scope, context, types);
  }
  inferAstLimitParameters(ast.limit, types);
  inferAstReturningParameters(ast, environment.scope, context, types);
}

function inferAstDeleteParameters(ast, environment, context, types) {
  if (ast.where) inferAstExpressionParameters(ast.where, environment.scope, context, types);
  for (const reference of normaliseAstReferences(ast.from)) {
    if (reference.expr?.ast) {
      const child = buildAstEnvironment(reference.expr.ast, context, environment);
      inferAstStatementParameters(reference.expr.ast, child, context, types);
    }
    if (reference.on) inferAstExpressionParameters(reference.on, environment.scope, context, types);
  }
  for (const order of ast.orderby ?? []) {
    inferAstExpressionParameters(order.expr, environment.scope, context, types);
  }
  inferAstLimitParameters(ast.limit, types);
  inferAstReturningParameters(ast, environment.scope, context, types);
}

function inferAstReturningParameters(ast, scope, context, types) {
  for (const column of normaliseAstExpressions(ast.returning?.columns)) {
    inferAstExpressionParameters(astExpression(column), scope, context, types);
  }
}

function inferAstExpressionParameters(node, scope, context, types) {
  if (!node || node.type === "param") return;
  if (node.type === "expr" && node.expr) {
    inferAstExpressionParameters(node.expr, scope, context, types);
    return;
  }
  if (node.type === "cast") {
    if (node.expr?.type === "param") {
      const declared = (node.target ?? []).map((target) => target.dataType).join(" ");
      addType(types, node.expr.value, declaredType(declared, true));
    }
    inferAstExpressionParameters(node.expr, scope, context, types);
    return;
  }
  if (node.type === "binary_expr") {
    if (["->", "->>"].includes(node.operator)) addAstDirectParameters(node.right, types, "string");
    inferAstComparisonParameters(node, scope, context, types);
    inferAstExpressionParameters(node.left, scope, context, types);
    inferAstExpressionParameters(node.right, scope, context, types);
    return;
  }
  if (node.type === "function" || node.type === "aggr_func") {
    const name = String(astFunctionName(node) ?? "").toUpperCase();
    const args = astFunctionArgs(node);
    if (
      [
        "LOWER",
        "UPPER",
        "TRIM",
        "LTRIM",
        "RTRIM",
        "SUBSTR",
        "SUBSTRING",
        "REPLACE",
        "PRINTF",
        "FORMAT",
        "QUOTE",
        "LENGTH",
        "UNICODE",
      ].includes(name)
    ) {
      addAstDirectParameters(args[0], types, "string");
    }
    if (["ABS", "ROUND"].includes(name)) {
      for (const arg of args) addAstDirectParameters(arg, types, "number");
    } else if (["SUBSTR", "SUBSTRING", "ROUND"].includes(name)) {
      for (const arg of args.slice(1)) addAstDirectParameters(arg, types, "number");
    } else if (name === "REPLACE") {
      for (const arg of args.slice(1)) addAstDirectParameters(arg, types, "string");
    }
    if (["DATE", "TIME", "DATETIME", "JULIANDAY", "STRFTIME"].includes(name)) {
      for (const arg of args) addAstDirectParameters(arg, types, "string");
    }
    for (const arg of args) inferAstExpressionParameters(arg, scope, context, types);
    return;
  }
  if (node.type === "case") {
    if (node.expr) {
      inferAstExpressionParameters(node.expr, scope, context, types);
      const type = inferAstExpression(node.expr, scope, context).type;
      for (const arg of node.args ?? []) {
        if (arg.type === "when") addAstDirectParameters(arg.cond, types, type);
      }
    }
    for (const arg of node.args ?? []) {
      if (arg.cond) inferAstExpressionParameters(arg.cond, scope, context, types);
      if (arg.result) inferAstExpressionParameters(arg.result, scope, context, types);
    }
    return;
  }
  if (node.ast) {
    const child = buildAstEnvironment(node.ast, context, { scope, ctes: scope.ctes });
    inferAstStatementParameters(node.ast, child, context, types);
    return;
  }
  if (node.type === "expr_list") {
    for (const value of node.value ?? [])
      inferAstExpressionParameters(value, scope, context, types);
    return;
  }
  if (["unary_expr", "collate"].includes(node.type)) {
    inferAstExpressionParameters(node.expr ?? node.argument, scope, context, types);
    return;
  }
  inferAstGenericParameters(node, scope, context, types);
}

function inferAstComparisonParameters(node, scope, context, types) {
  const operator = String(node.operator ?? "").toUpperCase();
  if (
    ![
      "=",
      "==",
      "!=",
      "<>",
      "<",
      ">",
      "<=",
      ">=",
      "LIKE",
      "GLOB",
      "MATCH",
      "IS",
      "IS NOT",
      "IN",
      "NOT IN",
      "BETWEEN",
      "NOT BETWEEN",
    ].includes(operator)
  )
    return;

  const leftColumn = isAstColumnReference(node.left);
  const rightColumn = isAstColumnReference(node.right);
  if (leftColumn) {
    const inferred = inferAstExpression(node.left, scope, context);
    if (!inferred.fallback) {
      for (const parameter of astDirectParameters(node.right))
        addType(types, parameter.value, inferred.type);
    }
  }
  if (rightColumn) {
    const inferred = inferAstExpression(node.right, scope, context);
    if (!inferred.fallback) {
      for (const parameter of astDirectParameters(node.left))
        addType(types, parameter.value, inferred.type);
    }
  }
}

function isAstColumnReference(node) {
  return node?.type === "column_ref" || (node?.type === "expr" && node.expr?.type === "column_ref");
}

function astDirectParameters(node) {
  if (!node) return [];
  if (node.type === "param") return [node];
  if (node.type === "expr") return astDirectParameters(node.expr);
  if (node.type === "expr_list") return (node.value ?? []).flatMap(astDirectParameters);
  return [];
}

function addAstDirectParameters(node, types, type) {
  for (const parameter of astDirectParameters(node)) addType(types, parameter.value, type);
}

function inferAstLimitParameters(limit, types) {
  for (const value of limit?.value ?? []) addAstParametersInExpression(value, types, "number");
}

function addAstParametersInExpression(node, types, type) {
  if (!node || typeof node !== "object") return;
  if (node.type === "param") {
    addType(types, node.value, type);
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === "loc") continue;
    if (Array.isArray(value)) {
      for (const item of value) addAstParametersInExpression(item, types, type);
    } else if (value && typeof value === "object") {
      addAstParametersInExpression(value, types, type);
    }
  }
}

function normaliseAstExpressions(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function inferAstGenericParameters(node, scope, context, types) {
  if (!node || typeof node !== "object" || node.type === "param") return;
  for (const [key, value] of Object.entries(node)) {
    if (["loc", "type", "tableList", "columnList"].includes(key)) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item && typeof item === "object")
          inferAstExpressionParameters(item, scope, context, types);
      }
    } else if (value && typeof value === "object") {
      inferAstExpressionParameters(value, scope, context, types);
    }
  }
}
