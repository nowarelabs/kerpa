// The typed helpers every executor shares. A subclass supplies the two
// primitives (`execute`, `executeMultiple`); this class supplies `all`, `get`,
// `run` and `exec`, each returning a `Result`.

import { analyseSql } from "./SqlQuery.js";
import { Results } from "./Results.js";
import { RowDecoder } from "./RowDecoder.js";
import type { Executor, ResultSet, RowObject, RunResult, SqlValue } from "./SqlTypes.js";
import type { Result } from "./types.js";

export abstract class BaseExecutor implements Executor {
  protected abstract execute(sql: string, args: SqlValue[]): Promise<Result<ResultSet>>;
  protected abstract executeMultiple(sql: string): Promise<Result<void>>;

  async all<T = RowObject>(sql: string, args: SqlValue[] = []): Promise<Result<T[]>> {
    const result = await this.execute(sql, args);
    if (!result.ok) return result;
    return Results.ok(
      result.value.rows.map((row) => RowDecoder.object<T>(result.value.columns, row)),
    );
  }

  async get<T = RowObject>(sql: string, args: SqlValue[] = []): Promise<Result<T | null>> {
    const result = await this.execute(sql, args);
    if (!result.ok) return result;
    const row = result.value.rows[0];
    return Results.ok(row ? RowDecoder.object<T>(result.value.columns, row) : null);
  }

  async run(sql: string, args: SqlValue[] = []): Promise<Result<RunResult>> {
    const result = await this.execute(sql, args);
    if (!result.ok) return result;
    const lastInsertRowid =
      result.value.rowsAffected > 0 && insertsRows(sql) ? result.value.lastInsertRowid : undefined;
    return Results.ok({
      changes: result.value.rowsAffected,
      ...(lastInsertRowid !== undefined ? { lastInsertRowid } : {}),
    });
  }

  async exec(sql: string): Promise<Result<void>> {
    return this.executeMultiple(sql);
  }
}

function insertsRows(sql: string): boolean {
  const { tokens } = analyseSql(sql, { allowPositional: true });
  const first = tokens[0];
  if (first?.kind !== "word") return false;
  const kind = first.value.toLowerCase();
  if (kind === "insert" || kind === "replace") return true;
  if (kind !== "with") return false;

  let depth = 0;
  for (const token of tokens) {
    if (token.kind === "symbol") {
      if (token.value === "(") depth += 1;
      if (token.value === ")") depth -= 1;
    }
    if (
      depth === 0 &&
      token.kind === "word" &&
      ["insert", "replace"].includes(token.value.toLowerCase())
    ) {
      return true;
    }
  }
  return false;
}
