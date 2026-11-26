// Wire types shared by every part of the kernel.
//
// A `Result` is plain data on purpose: Cap'n Web serialises plain objects, and a
// class instance would not survive the RPC boundary. Behaviour lives in classes
// that build and consume these shapes; the shapes themselves stay inert.

export interface ProblemDefinition {
  status: number;
  title: string;
  slug: string;
}

/** One field-level validation failure carried in `problem.errors`. */
export interface ProblemFieldError {
  field: string;
  code: string;
  detail: string;
}

export interface ProblemDetails {
  /** URI reference identifying the problem type. */
  type: string;
  /** Short, human-readable summary, stable for the `code`. */
  title: string;
  /** HTTP status code that would be used for this problem. */
  status: number;
  /** Occurrence-specific explanation that is safe to show to a caller. */
  detail: string;
  /** Stable machine-readable code (extension member). */
  code: string;
  /** Request URI, when the failure is surfaced over HTTP. */
  instance?: string;
  /** Field-level validation failures (extension member). */
  errors?: ProblemFieldError[];
  /** Optional transport metadata, for example a peer's last contiguous sequence. */
  ackedSeq?: number;
  [extension: string]: unknown;
}

export type Result<T> = { ok: true; value: T } | { ok: false; problem: ProblemDetails };

export interface ProblemInit {
  instance?: string;
  errors?: ProblemFieldError[];
  [extension: string]: unknown;
}

export interface ProblemCatalog<P extends string = string> {
  prefix: string;
  problems: Record<P, ProblemDefinition>;
  /** Called for an error no rule matched. Defaults to `console.error`. */
  onUnhandled?: (error: unknown) => void;
}

/** What `ErrorMapper` needs from a factory, so the two do not import each other. */
export interface ProblemSink {
  problem(code: string, detail: string, init?: ProblemInit): ProblemDetails;
  fieldProblem(field: string, code: string, detail: string): ProblemFieldError;
}
