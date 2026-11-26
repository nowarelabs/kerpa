// Reconnect timing.
//
// Retry is opt-in per call, because retrying a write can duplicate it. The
// generated client enables it for reads and query and leaves writes to the
// caller (or to the durable mutation queue, which has idempotency keys).

import type { ReconnectOptions } from "./types.js";

export class ReconnectPolicy {
  readonly attempts: number;
  readonly baseDelay: number;
  readonly maxDelay: number;
  readonly jitter: number;

  readonly #random: () => number;

  constructor(options: ReconnectOptions = {}) {
    this.attempts = options.attempts ?? 3;
    this.baseDelay = options.baseDelay ?? 250;
    this.maxDelay = options.maxDelay ?? 5000;
    this.jitter = options.jitter ?? 0.2;
    this.#random = options.random ?? Math.random;

    if (!Number.isInteger(this.attempts) || this.attempts < 1) {
      throw new RangeError("Reconnect attempts must be a positive integer.");
    }
    if (this.baseDelay < 0 || this.maxDelay < 0) {
      throw new RangeError("Reconnect delays must be non-negative.");
    }
    if (this.jitter < 0 || this.jitter > 1) {
      throw new RangeError("Reconnect jitter must be between 0 and 1.");
    }
  }

  /** Delay before retry number `attempt`, counting the first retry as zero. */
  delay(attempt: number): number {
    const raw = Math.min(this.maxDelay, this.baseDelay * 2 ** Math.max(0, attempt));
    if (this.jitter === 0) return Math.floor(raw);

    const spread = raw * this.jitter;
    return Math.max(0, Math.floor(raw - spread + this.#random() * spread * 2));
  }
}
