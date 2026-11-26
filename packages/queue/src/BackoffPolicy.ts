// Exponential backoff with bounded jitter.
//
// Retry timing is a policy object, not a constant sprinkled through the queue.
// Tests set `jitter: 0` to get exact delays; production keeps jitter visible in
// the constructor so two clients do not retry in lockstep.

import { QueueError } from "./QueueError.js";

export interface BackoffOptions {
  /** Delay after the first failure. Defaults to `1000`. */
  baseDelay?: number;
  /** Multiplier per attempt. Defaults to `2`. */
  factor?: number;
  /** Upper bound before jitter. Defaults to `30000`. */
  maxDelay?: number;
  /** Fraction of the delay added or removed at random. Defaults to `0.2`. */
  jitter?: number;
  /** Test seam for randomness. */
  random?: () => number;
}

export class BackoffPolicy {
  readonly baseDelay: number;
  readonly factor: number;
  readonly maxDelay: number;
  readonly jitter: number;

  readonly #random: () => number;

  constructor(options: BackoffOptions = {}) {
    this.baseDelay = options.baseDelay ?? 1000;
    this.factor = options.factor ?? 2;
    this.maxDelay = options.maxDelay ?? 30_000;
    this.jitter = options.jitter ?? 0.2;
    this.#random = options.random ?? Math.random;

    if (this.baseDelay < 0 || this.factor < 1 || this.maxDelay < 0) {
      throw new QueueError("INVALID_BACKOFF", "Backoff delays must be non-negative.");
    }

    if (this.jitter < 0 || this.jitter > 1) {
      throw new QueueError("INVALID_BACKOFF", "Backoff jitter must be between 0 and 1.");
    }
  }

  /** Delay after `attempt` failures; attempt 1 uses `baseDelay * factor`. */
  delay(attempt: number): number {
    const step = Math.max(0, attempt);
    const raw = Math.min(this.maxDelay, this.baseDelay * this.factor ** step);

    if (this.jitter === 0) return Math.floor(raw);

    const spread = raw * this.jitter;
    return Math.max(0, Math.floor(raw - spread + this.#random() * spread * 2));
  }
}
