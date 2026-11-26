// The codes every Kerpa project gets. The catalog is data, not policy:
// applications extend it by building their own `ProblemFactory`.

import type { ProblemDefinition } from "./types.js";

export class DefaultProblems {
  static readonly prefix = "https://kerpa.dev/problems/";

  static readonly catalog = {
    DUPLICATE_FIELD_ERROR: {
      status: 409,
      title: "Duplicate field",
      slug: "duplicate-field",
    },
    VALIDATION_ERROR: {
      status: 422,
      title: "Validation failed",
      slug: "validation",
    },
    INVALID_FORMAT: {
      status: 422,
      title: "Invalid format",
      slug: "invalid-format",
    },
    MISSING_REQUIRED_FIELD: {
      status: 422,
      title: "Missing required field",
      slug: "missing-required-field",
    },
    PAYLOAD_TOO_LARGE: {
      status: 413,
      title: "Payload too large",
      slug: "payload-too-large",
    },
    UNAUTHORIZED_ERROR: {
      status: 401,
      title: "Unauthorized",
      slug: "unauthorized",
    },
    FORBIDDEN_ERROR: { status: 403, title: "Forbidden", slug: "forbidden" },
    TOKEN_REVOKED: {
      status: 401,
      title: "Token revoked",
      slug: "token-revoked",
    },
    RESOURCE_NOT_FOUND: {
      status: 404,
      title: "Resource not found",
      slug: "resource-not-found",
    },
    INVALID_STATE_TRANSITION: {
      status: 409,
      title: "Invalid state transition",
      slug: "invalid-state-transition",
    },
    CONCURRENCY_CONFLICT: {
      status: 409,
      title: "Concurrency conflict",
      slug: "concurrency-conflict",
    },
    RATE_LIMIT_EXCEEDED: {
      status: 429,
      title: "Rate limit exceeded",
      slug: "rate-limit-exceeded",
    },
    TIMEOUT_ERROR: { status: 504, title: "Timeout", slug: "timeout" },
    SERVICE_UNAVAILABLE: {
      status: 503,
      title: "Service unavailable",
      slug: "service-unavailable",
    },
    INTERNAL_ERROR: {
      status: 500,
      title: "Internal server error",
      slug: "internal-error",
    },
  } as const satisfies Record<string, ProblemDefinition>;
}

export type DefaultProblemCode = keyof typeof DefaultProblems.catalog;
