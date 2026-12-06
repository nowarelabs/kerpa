// Tenant/store scoping for generated table services.
//
// A scope is plain data: one column and one value. The planner adds it to
// every read and write, so a caller cannot read or modify another tenant's row
// by forgetting a filter. The application decides where the value comes from
// (a session, a header, a cell name); this module only enforces it.

import { ProblemFactory } from "./ProblemFactory.js";
import { Results } from "./Results.js";
import { SqlIdentifier } from "./SqlIdentifier.js";
import type { SqlValue } from "./SqlTypes.js";
import type { TableMeta } from "./table.js";
import type { Result } from "./types.js";

export interface Scope {
  /** The column that carries the scope on every scoped table. */
  readonly column: string;
  readonly value: SqlValue;
  /** Optional human-readable name used in diagnostics. */
  readonly label?: string;
}

export interface ScopeClause {
  sql: string;
  args: SqlValue[];
}

export class Scopes {
  static of(column: string, value: SqlValue, label?: string): Scope {
    return { column, value, label };
  }

  /** True when the scope value is bindable. */
  static valid(scope: Scope): Result<Scope> {
    if (typeof scope.column !== "string" || scope.column.trim() === "") {
      return Results.fail(
        ProblemFactory.standard.problem(
          "VALIDATION_ERROR",
          "A scope needs a non-empty column name.",
        ),
      );
    }
    if (scope.value === null) {
      return Results.fail(
        ProblemFactory.standard.problem("UNAUTHORIZED_ERROR", "A scope value is required."),
      );
    }
    return Results.ok(scope);
  }

  /**
   * Resolves the scope a table must use.
   *
   * Returns `null` when neither the table nor the caller is scoped. Fails when
   * a required scope is missing or when the caller's scope names the wrong
   * column.
   */
  static resolve(
    meta: TableMeta,
    scope: Scope | null | undefined,
    required: boolean,
  ): Result<Scope | null> {
    const column = meta.scope;
    if (column === undefined) {
      return Results.ok(null);
    }

    if (scope === null || scope === undefined) {
      if (!required) return Results.ok(null);
      return Results.fail(
        ProblemFactory.standard.problem(
          "UNAUTHORIZED_ERROR",
          `${meta.name} requires a ${column} scope.`,
        ),
      );
    }

    if (scope.column !== column) {
      return Results.fail(
        ProblemFactory.standard.problem(
          "FORBIDDEN_ERROR",
          `The caller's scope is ${scope.column}, but ${meta.name} is scoped by ${column}.`,
        ),
      );
    }

    return Scopes.valid(scope);
  }

  /** `AND "column" = ?`, or an empty clause when there is no scope. */
  static clause(scope: Scope | null | undefined): ScopeClause {
    if (scope === null || scope === undefined) return { sql: "", args: [] };
    return {
      sql: ` AND ${SqlIdentifier.quote(scope.column)} = ?`,
      args: [scope.value],
    };
  }

  /** The WHERE form, for statements that do not already have a predicate. */
  static where(scope: Scope | null | undefined): ScopeClause {
    if (scope === null || scope === undefined) return { sql: "", args: [] };
    return {
      sql: ` WHERE ${SqlIdentifier.quote(scope.column)} = ?`,
      args: [scope.value],
    };
  }

  /**
   * Pins the scope column on a row that is about to be written.
   *
   * A caller may not supply a different value for the scope column; the
   * session's scope always wins.
   */
  static apply(
    row: Record<string, unknown>,
    scope: Scope | null | undefined,
  ): Result<Record<string, unknown>> {
    if (scope === null || scope === undefined) return Results.ok(row);

    const current = row[scope.column];
    if (current !== undefined && current !== null && current !== scope.value) {
      return Results.fail(
        ProblemFactory.standard.problem(
          "FORBIDDEN_ERROR",
          `"${scope.column}" is owned by the caller's scope and cannot be changed.`,
        ),
      );
    }

    row[scope.column] = scope.value;
    return Results.ok(row);
  }

  /** The scope value as a string, or an empty string when absent. */
  static id(scope: Scope | null | undefined): string {
    if (scope === null || scope === undefined) return "";
    return String(scope.value);
  }
}
