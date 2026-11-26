// Envelope decoding.
//
// The backend never throws across its boundary; it returns `{ ok, value }` or
// `{ ok, problem }`. This class turns the first into a value and the second into
// `BackendError`, and treats anything else as a protocol failure.

import { BackendError } from "./BackendError.js";
import { RpcProtocolError } from "./RpcProtocolError.js";
import type { RpcEnvelope, RpcProblem } from "./types.js";

export class EnvelopeDecoder {
  decode<T>(value: unknown): T {
    if (!EnvelopeDecoder.isEnvelope(value)) throw new RpcProtocolError(value);
    if (value.ok) return value.value as T;
    throw new BackendError(value.problem);
  }

  static isEnvelope(value: unknown): value is RpcEnvelope<unknown> {
    if (typeof value !== "object" || value === null || !("ok" in value)) return false;

    const candidate = value as { ok?: unknown; value?: unknown; problem?: unknown };
    if (candidate.ok === true) return "value" in candidate;
    if (candidate.ok === false) return EnvelopeDecoder.isProblem(candidate.problem);
    return false;
  }

  private static isProblem(value: unknown): value is RpcProblem {
    if (typeof value !== "object" || value === null) return false;
    const problem = value as Partial<RpcProblem>;
    return typeof problem.detail === "string" && typeof problem.code === "string";
  }
}
