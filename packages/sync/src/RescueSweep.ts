// Scans for scopes with pending outbox backlog and non-terminal errors.
//
// Read-only safety net: the caller arms one cell per returned entry, keeping
// the sweep independent of Durable Object bindings.

import { Results, type Result } from "@kerpa/backend";

import { BackoffPolicy } from "./BackoffPolicy.js";
import type { OutboxStore, SyncBacklogEntry } from "./types.js";

export interface RescueSweepResult {
  entries: SyncBacklogEntry[];
  sweptAt: number;
}

export class RescueSweep {
  constructor(private readonly store: OutboxStore) {}

  async sweep(now: number = Date.now()): Promise<Result<RescueSweepResult>> {
    const backlog = await this.store.backlog();
    if (!backlog.ok) return backlog;

    return Results.ok({
      entries: backlog.value.filter(
        (entry) => entry.backlog > 0 && !BackoffPolicy.isTerminalErrorText(entry.lastError),
      ),
      sweptAt: now,
    });
  }
}
