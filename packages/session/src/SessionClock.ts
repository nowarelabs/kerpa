// The time seam for session expiry.
//
// A test can advance the clock and run the scheduled callback without waiting
// for wall time. Production uses `setTimeout`.

export class SessionClock {
  /** The largest delay `setTimeout` honours without firing immediately. */
  static readonly maxDelay = 2_147_483_647;

  now(): number {
    return Date.now();
  }

  /** Run `task` after `delay` milliseconds; returns a cancel function. */
  after(delay: number, task: () => void): () => void {
    const timer = setTimeout(task, Math.max(0, delay));
    return () => clearTimeout(timer);
  }
}
