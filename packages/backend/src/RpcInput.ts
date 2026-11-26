// Safe reads from untrusted RPC input. Callers are untrusted, so a member is
// read only after the input is known to be a plain object.

export class RpcInput {
  static isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  /** The primary-key member of an RPC input object. */
  static id(input: unknown): unknown {
    return RpcInput.isRecord(input) ? input.id : undefined;
  }

  /** The patch member of an RPC input object. */
  static patch(input: unknown): unknown {
    return RpcInput.isRecord(input) ? input.patch : undefined;
  }
}
