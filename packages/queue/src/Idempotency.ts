// Idempotency keys.
//
// The key is derived from the operation name and the payload only. Retrying the
// same queued mutation therefore keeps one key, and enqueueing the same intent
// twice collapses into one mutation instead of two server writes.

import { Fingerprint } from "./Fingerprint.js";

export class Idempotency {
  static key(name: string, payload: unknown): string {
    return `${name}:${Fingerprint.of(payload)}`;
  }

  static matches(left: string, right: string): boolean {
    return left === right;
  }
}
