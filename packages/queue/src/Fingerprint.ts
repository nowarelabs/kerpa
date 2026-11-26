// Stable content fingerprints.
//
// Idempotency needs the same payload to produce the same key on every device
// and every reload. Canonical JSON sorts object keys and rejects cycles, so two
// structurally equal payloads cannot drift apart because of property order.

import { QueueError } from "./QueueError.js";

export class Fingerprint {
  /** FNV-1a over canonical JSON, as 16 lowercase hex characters. */
  static of(value: unknown): string {
    const text = Fingerprint.canonical(value);
    let hash = 0xcbf29ce484222325n;

    for (let index = 0; index < text.length; index++) {
      hash ^= BigInt(text.charCodeAt(index));
      hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
    }

    return hash.toString(16).padStart(16, "0");
  }

  /** Deterministic JSON: sorted keys, no undefined object members, no cycles. */
  static canonical(value: unknown): string {
    return Fingerprint.encode(value, new Set());
  }

  private static encode(value: unknown, seen: Set<object>): string {
    if (value === null || typeof value === "boolean" || typeof value === "number") {
      return JSON.stringify(value);
    }

    if (typeof value === "string") return JSON.stringify(value);

    if (value === undefined) {
      throw new QueueError("INVALID_PAYLOAD", "A queue payload cannot contain undefined.");
    }

    if (typeof value === "bigint" || typeof value === "function" || typeof value === "symbol") {
      throw new QueueError("INVALID_PAYLOAD", `Cannot fingerprint a ${typeof value}.`);
    }

    if (Array.isArray(value)) {
      if (seen.has(value)) {
        throw new QueueError("INVALID_PAYLOAD", "A queue payload cannot contain a cycle.");
      }
      seen.add(value);
      const encoded = value.map((item) =>
        item === undefined ? "null" : Fingerprint.encode(item, seen),
      );
      seen.delete(value);
      return `[${encoded.join(",")}]`;
    }

    const object = value as Record<string, unknown>;
    if (seen.has(object)) {
      throw new QueueError("INVALID_PAYLOAD", "A queue payload cannot contain a cycle.");
    }

    seen.add(object);
    const entries = Object.keys(object)
      .sort()
      .filter((key) => object[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${Fingerprint.encode(object[key], seen)}`);
    seen.delete(object);

    return `{${entries.join(",")}}`;
  }
}
