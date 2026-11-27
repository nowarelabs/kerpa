// Exponential backoff with capped exponent and jitter, plus terminal error classification.

import type { ProblemDetails } from "@kerpa/backend";

export interface BackoffOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitter?: number;
}

const DEFAULT_TERMINAL_CODES = new Set(["UNAUTHORIZED_ERROR", "FORBIDDEN_ERROR"]);

export class BackoffPolicy {
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly jitter: number;

  constructor(options: BackoffOptions = {}) {
    this.baseDelayMs = options.baseDelayMs ?? 5_000;
    this.maxDelayMs = options.maxDelayMs ?? 15 * 60_000;
    this.jitter = options.jitter ?? 0.2;
  }

  delayMs(failures: number, random: () => number = Math.random): number {
    const count = Math.max(1, failures);
    const step = Math.min(count, 16);
    const base = Math.min(this.maxDelayMs, this.baseDelayMs * 2 ** (step - 1));
    const factor = 1 + random() * this.jitter;
    return Math.round(base * factor);
  }

  isTerminal(problem: ProblemDetails): boolean {
    return DEFAULT_TERMINAL_CODES.has(problem.code);
  }

  static isTerminalErrorText(lastError: string | null | undefined): boolean {
    if (!lastError) return false;
    return (
      lastError.startsWith("UNAUTHORIZED_ERROR:") ||
      lastError.startsWith("FORBIDDEN_ERROR:")
    );
  }
}
