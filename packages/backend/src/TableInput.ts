// Validates caller input against one table's metadata.

import { PlanStage } from "./PlanStage.js";
import type { ProblemFactory } from "./ProblemFactory.js";
import type { DefaultProblemCode } from "./DefaultProblems.js";
import { Results } from "./Results.js";
import { RpcInput } from "./RpcInput.js";
import { SqlIdentifier } from "./SqlIdentifier.js";
import type { SqlValue } from "./SqlTypes.js";
import type { TableMeta } from "./table.js";
import type { Result } from "./types.js";

export class TableInput extends PlanStage {
  constructor(
    private readonly meta: TableMeta,
    problems?: ProblemFactory<DefaultProblemCode>,
  ) {
    super(problems);
  }

  get primaryKey(): string {
    return this.meta.primaryKey[0] ?? "id";
  }

  /** `undefined` is an empty object; anything but a plain object is rejected. */
  object(input: unknown, label: string): Result<Record<string, unknown>> {
    if (input === undefined) return Results.ok({});
    if (!RpcInput.isRecord(input)) {
      return this.reject("VALIDATION_ERROR", `${this.meta.name}: ${label} must be an object.`);
    }
    return Results.ok(input);
  }

  /** Validates that the input only names real columns and returns those names. */
  columns(input: unknown, label: string, writableOnly = false): Result<string[]> {
    const object = this.object(input, label);
    if (!object.ok) return object;

    const keys: string[] = [];
    const errors = [];
    for (const [key, value] of Object.entries(object.value)) {
      if (value === undefined) continue;
      if (!this.meta.columns.includes(key)) {
        errors.push(
          this.problems.fieldProblem(
            key,
            "VALIDATION_ERROR",
            `"${key}" is not a column of ${this.meta.name}.`,
          ),
        );
        continue;
      }
      if (writableOnly && !this.meta.writable.includes(key)) {
        errors.push(
          this.problems.fieldProblem(
            key,
            "VALIDATION_ERROR",
            `"${key}" is not a writable column of ${this.meta.name}.`,
          ),
        );
        continue;
      }
      keys.push(key);
    }
    if (errors.length > 0) {
      return this.reject(
        "VALIDATION_ERROR",
        `${this.meta.name}: unknown columns in ${label}.`,
        errors,
      );
    }

    // Emit columns in declared order, not property order, so a plan is identical
    // regardless of how the caller built the object.
    const position = new Map(this.meta.columns.map((name, index) => [name, index]));
    return Results.ok(keys.sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0)));
  }

  /** A bindable value. Non-finite numbers and unsupported types are rejected. */
  value(value: unknown, field: string): Result<SqlValue> {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "bigint" ||
      typeof value === "boolean" ||
      value instanceof Date ||
      value instanceof ArrayBuffer ||
      value instanceof Uint8Array
    ) {
      return Results.ok(value as SqlValue);
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        return this.rejectField(
          field,
          "INVALID_FORMAT",
          `"${field}" must be a finite number.`,
          "Expected a finite number.",
        );
      }
      return Results.ok(value);
    }
    return this.rejectField(
      field,
      "INVALID_FORMAT",
      `"${field}" has an unsupported value type.`,
      "Unsupported value type.",
    );
  }

  /** A primary-key value: a non-empty string or a finite number. */
  key(id: unknown): Result<SqlValue> {
    const key = this.primaryKey;
    if (id === undefined || id === null) {
      return this.rejectField(key, "MISSING_REQUIRED_FIELD", `"${key}" is required.`);
    }
    if (typeof id === "string") {
      if (id.length === 0) {
        return this.rejectField(key, "INVALID_FORMAT", `"${key}" must not be empty.`);
      }
      return Results.ok(id);
    }
    if (typeof id === "number" && Number.isFinite(id)) return Results.ok(id);
    return this.rejectField(key, "INVALID_FORMAT", `"${key}" must be a string or number.`);
  }

  /** Rejects a row that lacks a required, caller-supplied NOT NULL column. */
  complete(row: Record<string, unknown>): Result<true> {
    const missing = this.meta.columns.filter(
      (column) =>
        this.meta.writable.includes(column) &&
        !this.meta.nullable.includes(column) &&
        !this.meta.databaseDefaults.includes(column) &&
        this.meta.defaults[column] === undefined &&
        row[column] === undefined,
    );
    if (missing.length === 0) return Results.ok(true);

    return this.reject(
      "MISSING_REQUIRED_FIELD",
      `${this.meta.name}: missing required ${missing.length === 1 ? "field" : "fields"}: ${missing.join(", ")}.`,
      missing.map((field) =>
        this.problems.fieldProblem(field, "MISSING_REQUIRED_FIELD", `"${field}" is required.`),
      ),
    );
  }

  /** The quoted form of a column name, after checking it exists on the table. */
  column(name: unknown): Result<string> {
    if (typeof name !== "string") {
      return this.rejectField(
        "column",
        "INVALID_FORMAT",
        "A column name must be a string.",
        "Expected a string.",
      );
    }
    if (!this.meta.columns.includes(name)) {
      return this.rejectField(
        name,
        "VALIDATION_ERROR",
        `Unknown column "${name}" on ${this.meta.name}.`,
        `"${name}" is not a column of ${this.meta.name}.`,
      );
    }
    return Results.ok(SqlIdentifier.quote(name));
  }
}
