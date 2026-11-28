import { scanSql, type SqlToken } from "./sql.js";

export function normaliseSql(sql: string): string {
  const tokens = scanSql(sql).tokens;
  let output = "";
  let previous: SqlToken | undefined;

  for (const token of tokens) {
    const value = token.value;
    if (previous !== undefined && separated(previous, token)) output += " ";
    output += value;
    previous = token;
  }
  return output;
}

function separated(previous: SqlToken, current: SqlToken): boolean {
  if ([")", ",", ";", ".", "("].includes(current.value)) return false;
  if (["(", "."].includes(previous.value)) return false;
  if (
    previous.kind === "word" &&
    previous.value.toLowerCase() === "x" &&
    current.kind === "quoted"
  ) {
    return previous.end !== current.start;
  }
  return true;
}
