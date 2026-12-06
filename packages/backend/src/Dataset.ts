// Server-side read models.
//
// A dataset is a declarative projection: a named set of table reads assembled
// into one document. It is the framework half of a store/catalog read model;
// the application still chooses which tables and columns the document needs.
//
// The loader quotes every identifier and binds every value. A source with a
// `scopeColumn` is filtered by the caller's scope, so a read model cannot leak
// another tenant's rows.

import type { Database } from "./Database.js";
import { Results } from "./Results.js";
import { SqlIdentifier } from "./SqlIdentifier.js";
import type { SqlValue } from "./SqlTypes.js";
import type { Result } from "./types.js";

export interface DatasetSource {
  /** Property name on the document. */
  key: string;
  table: string;
  /** Columns to read. Omit for `*`. */
  columns?: string[];
  /** Static equality filters, applied before the scope filter. */
  where?: Record<string, SqlValue>;
  /** Column that carries the scope. Defaults to the definition's `scopeColumn`. */
  scopeColumn?: string;
  /** Column to order by. */
  orderBy?: string;
  direction?: "asc" | "desc";
  limit?: number;
  /** Return the first row (or null) instead of an array. */
  single?: boolean;
}

export interface DatasetDefinition {
  name: string;
  /** The column every scoped source is filtered by. */
  scopeColumn?: string;
  sources: readonly DatasetSource[];
}

export interface DatasetDocument {
  /** The scope the document was loaded for. */
  scopeId: string;
  [key: string]: unknown;
}

export class DatasetLoader {
  constructor(private readonly db: Database) {}

  async load(
    definition: DatasetDefinition,
    scope: string | null,
  ): Promise<Result<DatasetDocument>> {
    const document: DatasetDocument = { scopeId: scope ?? "" };

    for (const source of definition.sources) {
      const sql = this.sql(definition, source, scope);
      if (!sql.ok) return sql;

      const rows = await this.db.all<Record<string, unknown>>(sql.value.sql, sql.value.args);
      if (!rows.ok) return rows;

      document[source.key] = source.single ? (rows.value[0] ?? null) : rows.value;
    }

    return Results.ok(document);
  }

  /** The SELECT for one source. Exposed so a project can inspect or test it. */
  sql(
    definition: DatasetDefinition,
    source: DatasetSource,
    scope: string | null,
  ): Result<{ sql: string; args: SqlValue[] }> {
    const table = identifier(source.table, "table");
    if (!table.ok) return table;

    const columns =
      source.columns === undefined || source.columns.length === 0
        ? "*"
        : source.columns.map((column) => SqlIdentifier.quote(column)).join(", ");

    const where: string[] = [];
    const args: SqlValue[] = [];

    for (const [column, value] of Object.entries(source.where ?? {})) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(column)) {
        return Results.fail(
          this.problem(`Dataset ${definition.name} has an invalid where column "${column}".`),
        );
      }
      where.push(
        value === null
          ? `${SqlIdentifier.quote(column)} IS NULL`
          : `${SqlIdentifier.quote(column)} = ?`,
      );
      if (value !== null) args.push(value);
    }

    const scopeColumn = source.scopeColumn ?? definition.scopeColumn;
    if (scopeColumn !== undefined && scope !== null && scope !== "") {
      where.push(`${SqlIdentifier.quote(scopeColumn)} = ?`);
      args.push(scope);
    }

    const order =
      source.orderBy === undefined
        ? ""
        : ` ORDER BY ${SqlIdentifier.quote(source.orderBy)} ${source.direction === "desc" ? "DESC" : "ASC"}`;
    const limit =
      source.limit !== undefined
        ? ` LIMIT ${Math.max(0, Math.trunc(source.limit))}`
        : source.single
          ? " LIMIT 1"
          : "";

    return Results.ok({
      sql: `SELECT ${columns} FROM ${SqlIdentifier.quote(source.table)}${
        where.length > 0 ? ` WHERE ${where.join(" AND ")}` : ""
      }${order}${limit}`,
      args,
    });
  }

  private problem(detail: string) {
    return {
      type: "https://kerpa.dev/problems/validation",
      title: "Validation failed",
      status: 422,
      detail,
      code: "VALIDATION_ERROR",
    };
  }
}

function identifier(value: string, label: string): Result<string> {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
    return Results.fail({
      type: "https://kerpa.dev/problems/validation",
      title: "Validation failed",
      status: 422,
      detail: `Dataset ${label} "${value}" is not a valid identifier.`,
      code: "VALIDATION_ERROR",
    });
  }
  return Results.ok(value);
}
