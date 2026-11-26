/** An authorization configuration failure with a stable code. */
export class AccessError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "AccessError";
    this.code = code;
  }
}
