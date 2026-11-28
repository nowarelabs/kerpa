import parserPackage from "node-sql-parser/build/sqlite.js";

const { Parser } = parserPackage;
const parser = new Parser();

export function parseSqlAst(source, tokens) {
  const sql = normaliseParameters(source, tokens);
  try {
    const parsed = parser.astify(sql, {
      database: "sqlite",
      parseOptions: { includeLocations: true },
    });
    const statements = Array.isArray(parsed) ? parsed : [parsed];
    return statements.length === 1 ? statements[0] : undefined;
  } catch {
    return undefined;
  }
}

function normaliseParameters(source, tokens) {
  let cursor = 0;
  let output = "";
  for (const token of tokens) {
    if (token.type !== "parameter") continue;
    output += `${source.slice(cursor, token.start)}:${token.value}`;
    cursor = token.end;
  }
  return output + source.slice(cursor);
}
