// Turns whatever a driver or a bug threw into a Problem Details document.
//
// Drivers, SQL text and stack traces never reach a caller: each known failure
// maps to a stable code with a message that is safe to show, and anything
// unrecognised is reported to `onUnhandled` and surfaced as INTERNAL_ERROR.

import { SqlContractError } from "./SqlQuery.js";
import type { ProblemDetails, ProblemSink } from "./types.js";

interface Rule {
  pattern: RegExp;
  code: string;
  detail: string;
}

export class ErrorMapper {
  private static readonly UNIQUE = /UNIQUE constraint failed: ([A-Za-z0-9_.,\s]+)/i;
  private static readonly NOT_NULL = /NOT NULL constraint failed: (?:[^.\s]+\.)?([A-Za-z0-9_]+)/i;

  private static readonly RULES: readonly Rule[] = [
    {
      pattern: /CHECK constraint failed/i,
      code: "VALIDATION_ERROR",
      detail: "A value does not satisfy a database constraint.",
    },
    {
      pattern: /FOREIGN KEY constraint failed/i,
      code: "VALIDATION_ERROR",
      detail: "A referenced record does not exist.",
    },
    {
      pattern: /append-only/i,
      code: "INVALID_STATE_TRANSITION",
      detail: "This record is append-only and cannot be changed.",
    },
    {
      pattern: /database is locked|SQLITE_BUSY|\bbusy\b/i,
      code: "CONCURRENCY_CONFLICT",
      detail: "The database is busy; retry the request.",
    },
    {
      pattern: /timeout|timed out|ETIMEDOUT/i,
      code: "TIMEOUT_ERROR",
      detail: "The database request timed out.",
    },
    {
      pattern:
        /client is closed|database is closed|connection (?:lost|closed|refused)|network|service unavailable/i,
      code: "SERVICE_UNAVAILABLE",
      detail: "The database is temporarily unavailable.",
    },
    {
      pattern:
        /bigint outside the safe integer range|invalid sql identifier|only supports positional/i,
      code: "INVALID_FORMAT",
      detail: "A request value is not in a format this service accepts.",
    },
  ];

  constructor(
    private readonly problems: ProblemSink,
    private readonly onUnhandled: (error: unknown) => void = (error) =>
      console.error("[kerpa] unhandled error", error),
  ) {}

  map(error: unknown): ProblemDetails {
    const message = error instanceof Error ? error.message : String(error ?? "");
    const name = error instanceof Error ? error.name : "";

    if (error instanceof SqlContractError) {
      return this.problems.problem(
        "INVALID_FORMAT",
        "The SQL query or parameter binding format is invalid.",
      );
    }

    return (
      this.duplicate(message) ??
      this.missing(message) ??
      this.byRule(message) ??
      this.byType(name) ??
      this.unhandled(error)
    );
  }

  private duplicate(message: string): ProblemDetails | null {
    const match = ErrorMapper.UNIQUE.exec(message);
    if (!match) return null;

    const columns = match[1]!
      .split(",")
      .map((entry) => entry.trim().split(".").pop() ?? entry.trim())
      .filter(Boolean);
    const label = columns.join(", ") || "field";

    return this.problems.problem(
      "DUPLICATE_FIELD_ERROR",
      `A record with the same ${label} already exists.`,
      {
        errors: columns.map((column) =>
          this.problems.fieldProblem(
            column,
            "DUPLICATE_FIELD_ERROR",
            `The value for "${column}" is already in use.`,
          ),
        ),
      },
    );
  }

  private missing(message: string): ProblemDetails | null {
    const match = ErrorMapper.NOT_NULL.exec(message);
    if (!match) return null;

    const column = match[1]!;
    return this.problems.problem(
      "MISSING_REQUIRED_FIELD",
      `The required field "${column}" is missing.`,
      {
        errors: [
          this.problems.fieldProblem(
            column,
            "MISSING_REQUIRED_FIELD",
            `"${column}" must be provided.`,
          ),
        ],
      },
    );
  }

  private byRule(message: string): ProblemDetails | null {
    const rule = ErrorMapper.RULES.find((entry) => entry.pattern.test(message));
    return rule ? this.problems.problem(rule.code, rule.detail) : null;
  }

  private byType(name: string): ProblemDetails | null {
    if (name !== "RangeError" && name !== "TypeError") return null;
    return this.problems.problem(
      "VALIDATION_ERROR",
      "The request could not be processed because a value has the wrong type.",
    );
  }

  private unhandled(error: unknown): ProblemDetails {
    this.onUnhandled(error);
    return this.problems.problem("INTERNAL_ERROR", "An unexpected error occurred.");
  }
}
