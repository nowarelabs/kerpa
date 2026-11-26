// The clock and timer seam for the queue.
//
// Time is injected so a retry test can advance without sleeping. Subclasses
// override `now()` and `after()`; the default uses the host's timer.

export class QueueClock {
  now(): number {
    return Date.now();
  }

  /** Run `task` after `delay` milliseconds; returns a cancel function. */
  after(delay: number, task: () => void): () => void {
    const timer = setTimeout(task, Math.max(0, delay));
    return () => clearTimeout(timer);
  }
}
