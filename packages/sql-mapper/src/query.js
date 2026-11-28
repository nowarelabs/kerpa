import { parseSqlAst } from "./ast.js";
import { inferQuery } from "./inference.js";
import {
  findTopLevel,
  parameterNames,
  parseDirectives,
  positionAt,
  rewriteParameters,
  statementTokens,
  tokenize,
} from "./sql.js";

export class SqlFile {
  constructor(model) {
    this.fileName = model.fileName;
    this.typeName = model.typeName;
    this.source = model.source;
    this.sql = model.source;
    this.preparedSql = model.preparedSql;
    this.paramNames = model.paramNames;
    this.paramTypes = model.paramTypes;
    this.columns = model.columns;
    this.cardinality = model.cardinality;
    this.diagnostics = model.diagnostics;
  }

  static async parse(content, options = {}) {
    if (typeof content !== "string") throw new TypeError("SQL content must be a string.");
    const fileName = options.fileName ?? "<query>.sql";
    const schema = options.schema;
    const { tokens, diagnostics: lexical } = tokenize(content);
    const { directives, diagnostics: directiveDiagnostics } = parseDirectives(content);
    const diagnostics = [
      ...lexical.map((item) => diagnostic(fileName, content, item, 2001)),
      ...directiveDiagnostics.map((item) => diagnostic(fileName, content, item, 2004)),
    ];

    const statements = statementTokens(tokens);
    let statement = statements[0] ?? [];
    if (statements.length === 0) {
      diagnostics.push(
        diagnostic(
          fileName,
          content,
          { start: 0, length: 1, messageText: "SQL file is empty." },
          2002,
        ),
      );
    } else if (statements.length > 1) {
      const second = statements[1][0];
      diagnostics.push(
        diagnostic(
          fileName,
          content,
          {
            start: second.start,
            length: Math.max(1, second.end - second.start),
            messageText: "A .sql query file must contain exactly one executable statement.",
          },
          2002,
        ),
      );
      statement = statements[0];
    }

    const positional = tokens.find((token) => token.type === "symbol" && token.value === "?");
    if (positional) {
      diagnostics.push(
        diagnostic(
          fileName,
          content,
          {
            start: positional.start,
            length: positional.end - positional.start,
            messageText:
              "Use named SQL parameters (:name, @name or $name), not positional parameters.",
          },
          2002,
        ),
      );
    }

    const names = parameterNames(statement);
    const preparedSql = rewriteParameters(content, statement);
    let metadata = [];
    if (schema && !diagnostics.some((item) => item.severity !== "warning")) {
      try {
        metadata = schema.prepare(preparedSql);
      } catch (error) {
        diagnostics.push(
          diagnostic(
            fileName,
            content,
            {
              start: statement[0]?.start ?? 0,
              length: Math.max(1, (statement[0]?.end ?? 1) - (statement[0]?.start ?? 0)),
              messageText: error instanceof Error ? error.message : String(error),
            },
            2001,
          ),
        );
      }
    }

    const ast = parseSqlAst(content, tokens);
    const inferred = inferQuery(statement, metadata, schema, content, directives, ast);
    diagnostics.push(
      ...inferred.diagnostics.map((item) => diagnostic(fileName, content, item, item.code ?? 2901)),
    );

    for (const name of directives.params.keys()) {
      if (!names.includes(name)) {
        diagnostics.push(
          diagnostic(
            fileName,
            content,
            {
              start: 0,
              length: 1,
              messageText: `@kerpa param:${name} does not name a parameter in this query.`,
            },
            2004,
          ),
        );
      }
    }
    for (const name of directives.columns.keys()) {
      if (!inferred.columns.some((column) => column.name === name)) {
        diagnostics.push(
          diagnostic(
            fileName,
            content,
            {
              start: 0,
              length: 1,
              messageText: `@kerpa column:${name} does not name a result column in this query.`,
            },
            2004,
          ),
        );
      }
    }

    let cardinality =
      inferred.columns.length > 0 ? (hasLimitOne(statement) ? "maybeOne" : "many") : "exec";
    if (directives.cardinality) cardinality = directives.cardinality;
    if ((cardinality === "exec") !== (inferred.columns.length === 0)) {
      diagnostics.push(
        diagnostic(
          fileName,
          content,
          {
            start: 0,
            length: 1,
            messageText: `Cardinality "${cardinality}" contradicts the query's ${inferred.columns.length === 0 ? "lack of" : "presence of"} result columns.`,
          },
          2004,
        ),
      );
    }

    return new SqlFile({
      fileName,
      typeName: options.typeName,
      source: content,
      preparedSql,
      paramNames: names,
      paramTypes: inferred.paramTypes,
      columns: inferred.columns,
      cardinality,
      diagnostics: sortDiagnostics(diagnostics),
    });
  }

  toJSON() {
    return {
      fileName: this.fileName,
      typeName: this.typeName,
      sql: this.sql,
      paramNames: this.paramNames,
      cardinality: this.cardinality,
      params: Object.fromEntries(this.paramTypes),
      columns: this.columns.map(({ name, type }) => ({ name, type })),
      diagnostics: this.diagnostics,
    };
  }
}

function hasLimitOne(tokens) {
  const limit = findTopLevel(tokens, "LIMIT");
  if (limit === -1 || tokens[limit + 1]?.value !== "1") return false;
  const next = tokens[limit + 2];
  return next === undefined || next.value.toUpperCase() === "OFFSET";
}

function diagnostic(file, source, item, code) {
  const start = item.start ?? 0;
  const position = positionAt(source, start);
  return {
    file,
    start,
    length: item.length ?? 1,
    line: position.line,
    column: position.column,
    code,
    severity: item.severity ?? "error",
    messageText: item.messageText,
  };
}

function sortDiagnostics(diagnostics) {
  return diagnostics.sort(
    (left, right) =>
      compare(left.file, right.file) ||
      left.start - right.start ||
      left.code - right.code ||
      compare(left.messageText, right.messageText),
  );
}

function compare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}
