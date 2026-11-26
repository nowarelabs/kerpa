/** A generation failure with a stable code, so callers can classify it. */
export class GenerateError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "GenerateError";
    this.code = code;
  }
}
