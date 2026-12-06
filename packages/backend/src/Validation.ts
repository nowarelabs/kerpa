// Schema-derived validation.
//
// The SQL planner already checks column names, nullability and bindable value
// types. This module adds the part a schema cannot express: field formats,
// lengths, ranges, enums and cross-field rules. Generated modules describe the
// rules as data; the application owns the policy that is not derivable.

import { ProblemFactory } from "./ProblemFactory.js";
import { Results } from "./Results.js";
import type { ProblemFieldError, Result } from "./types.js";

export type FieldKind = "string" | "number" | "integer" | "boolean" | "blob" | "json" | "unknown";

export interface FieldRule {
  type?: FieldKind;
  nullable?: boolean;
  /** Required on create. Ignored when `partial` is true. */
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  /** A regular expression source string, so the rule stays serialisable. */
  pattern?: string;
  enum?: readonly (string | number | boolean | null)[];
}

export type FieldRules = Record<string, FieldRule>;

export interface ValidationOptions {
  /** Treat the input as an update: only validate keys that are present. */
  partial?: boolean;
  /** Reject keys the rules do not mention. Defaults to true. */
  strict?: boolean;
}

export class Validation {
  static readonly problems = ProblemFactory.standard;

  /**
   * Validates a plain record against generated field rules.
   *
   * The returned value is the same record with only the checked keys, so a
   * generated use case can pass it straight to the planner.
   */
  static record(
    input: unknown,
    rules: FieldRules,
    options: ValidationOptions = {},
  ): Result<Record<string, unknown>> {
    if (!isRecord(input)) {
      return Results.fail(
        Validation.problems.problem("VALIDATION_ERROR", "Expected an object."),
      );
    }

    const errors: ProblemFieldError[] = [];
    const value: Record<string, unknown> = {};
    const strict = options.strict ?? true;

    if (strict) {
      for (const key of Object.keys(input)) {
        if (!(key in rules)) {
          errors.push(
            Validation.problems.fieldProblem(
              key,
              "VALIDATION_ERROR",
              `"${key}" is not an accepted field.`,
            ),
          );
        }
      }
    }

    for (const [field, rule] of Object.entries(rules)) {
      const present = Object.prototype.hasOwnProperty.call(input, field);
      const current = input[field];

      if (!present || current === undefined) {
        if (!options.partial && rule.required === true) {
          errors.push(
            Validation.problems.fieldProblem(
              field,
              "MISSING_REQUIRED_FIELD",
              `"${field}" is required.`,
            ),
          );
        }
        continue;
      }

      if (current === null) {
        if (rule.nullable === true) {
          value[field] = null;
          continue;
        }
        errors.push(
          Validation.problems.fieldProblem(
            field,
            "VALIDATION_ERROR",
            `"${field}" cannot be null.`,
          ),
        );
        continue;
      }

      const checked = Validation.field(current, rule, field);
      if (!checked.ok) {
        errors.push(...(checked.problem.errors ?? []));
        continue;
      }
      value[field] = checked.value;
    }

    if (errors.length > 0) {
      return Results.fail(
        Validation.problems.problem("VALIDATION_ERROR", "Validation failed.", { errors }),
      );
    }

    return Results.ok(value);
  }

  /** Validates one field and returns its value unchanged on success. */
  static field(value: unknown, rule: FieldRule, field = "value"): Result<unknown> {
    const fail = (code: "VALIDATION_ERROR" | "INVALID_FORMAT", detail: string) =>
      Results.fail<unknown>(
        Validation.problems.problem(code, detail, {
          errors: [Validation.problems.fieldProblem(field, code, detail)],
        }),
      );

    if (rule.enum !== undefined && !rule.enum.includes(value as never)) {
      return fail("VALIDATION_ERROR", `"${field}" is not one of the allowed values.`);
    }

    switch (rule.type) {
      case "string": {
        if (typeof value !== "string") return fail("INVALID_FORMAT", `"${field}" must be text.`);
        if (rule.minLength !== undefined && value.length < rule.minLength) {
          return fail("INVALID_FORMAT", `"${field}" must be at least ${rule.minLength} characters.`);
        }
        if (rule.maxLength !== undefined && value.length > rule.maxLength) {
          return fail("INVALID_FORMAT", `"${field}" must be at most ${rule.maxLength} characters.`);
        }
        if (rule.pattern !== undefined && !new RegExp(rule.pattern).test(value)) {
          return fail("INVALID_FORMAT", `"${field}" has an invalid format.`);
        }
        return Results.ok(value);
      }
      case "number":
      case "integer": {
        if (typeof value !== "number" || !Number.isFinite(value)) {
          return fail("INVALID_FORMAT", `"${field}" must be a number.`);
        }
        if (rule.type === "integer" && !Number.isInteger(value)) {
          return fail("INVALID_FORMAT", `"${field}" must be an integer.`);
        }
        if (rule.min !== undefined && value < rule.min) {
          return fail("VALIDATION_ERROR", `"${field}" must be at least ${rule.min}.`);
        }
        if (rule.max !== undefined && value > rule.max) {
          return fail("VALIDATION_ERROR", `"${field}" must be at most ${rule.max}.`);
        }
        return Results.ok(value);
      }
      case "boolean":
        return typeof value === "boolean"
          ? Results.ok(value)
          : fail("INVALID_FORMAT", `"${field}" must be a boolean.`);
      case "blob":
        return value instanceof ArrayBuffer || value instanceof Uint8Array
          ? Results.ok(value)
          : fail("INVALID_FORMAT", `"${field}" must be binary data.`);
      case "json":
        return isRecord(value) || Array.isArray(value)
          ? Results.ok(value)
          : fail("INVALID_FORMAT", `"${field}" must be JSON data.`);
      case "unknown":
      case undefined:
        return Results.ok(value);
    }

    return Results.ok(value);
  }

  /** The TypeScript type a field kind maps to, for generated declarations. */
  static typeOf(rule: FieldRule): string {
    const base =
      rule.type === "number" || rule.type === "integer"
        ? "number"
        : rule.type === "boolean"
          ? "boolean"
          : rule.type === "blob"
            ? "ArrayBuffer"
            : rule.type === "json" || rule.type === "unknown"
              ? "unknown"
              : "string";
    return rule.nullable === true ? `${base} | null` : base;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
