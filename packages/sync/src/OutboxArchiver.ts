// Two-phase outbox archival and retention pruning.
//
// Phase 1 copies acknowledged events to an `ArchiveSink` and records an
// immutable archive marker. Phase 2 prunes payloads whose marker is older than
// the retention window. Both phases walk bounded pages per sweep so a single
// trigger stays within request budgets.

import { ProblemFactory, Results, Ulid, type Result } from "@kerpa/backend";

import type { ArchiveSink, OutboxStore, SyncEvent } from "./types.js";

export const DEFAULT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export interface OutboxArchiveOptions {
  retentionMs?: number;
  archivePageSize?: number;
  prunePageSize?: number;
  archiveMaxPages?: number;
  pruneMaxPages?: number;
  keyFor?: (event: SyncEvent) => string;
}

export interface OutboxArchiveResult {
  scanned: number;
  archived: number;
  pruned: number;
  mayHaveMore: boolean;
}

export class OutboxArchiver {
  readonly retentionMs: number;
  readonly archivePageSize: number;
  readonly prunePageSize: number;
  readonly archiveMaxPages: number;
  readonly pruneMaxPages: number;
  readonly keyFor: (event: SyncEvent) => string;

  constructor(
    private readonly store: OutboxStore,
    options: OutboxArchiveOptions = {},
  ) {
    this.retentionMs = options.retentionMs ?? DEFAULT_RETENTION_MS;
    this.archivePageSize = options.archivePageSize ?? 50;
    this.prunePageSize = options.prunePageSize ?? 50;
    this.archiveMaxPages = options.archiveMaxPages ?? 4;
    this.pruneMaxPages = options.pruneMaxPages ?? 4;
    this.keyFor =
      options.keyFor ??
      ((event) => `outbox/${event.scope}/${String(event.seq).padStart(12, "0")}.json`);
  }

  async sweep(
    archive: ArchiveSink,
    now: number = Date.now(),
  ): Promise<Result<OutboxArchiveResult>> {
    const archived = await this.#archivePages(archive, now);
    if (!archived.ok) return archived;

    const pruned = await this.#prunePages(now - this.retentionMs);
    if (!pruned.ok) return pruned;

    return Results.ok({
      scanned: archived.value.scanned,
      archived: archived.value.archived,
      pruned: pruned.value.pruned,
      mayHaveMore: archived.value.mayHaveMore || pruned.value.mayHaveMore,
    });
  }

  async #archivePages(
    archive: ArchiveSink,
    now: number,
  ): Promise<Result<{ scanned: number; archived: number; mayHaveMore: boolean }>> {
    let scanned = 0;
    let archived = 0;
    let mayHaveMore = false;

    for (let page = 0; page < this.archiveMaxPages; page += 1) {
      const candidates = await this.store.listToArchive(this.archivePageSize);
      if (!candidates.ok) return candidates;

      scanned += candidates.value.length;
      for (const event of candidates.value) {
        const objectKey = this.keyFor(event);
        let stored: { etag: string; size: number };
        try {
          stored = await archive.put(objectKey, JSON.stringify(event));
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          return Results.fail(
            ProblemFactory.standard.problem(
              "SERVICE_UNAVAILABLE",
              `Archiving failed for scope ${event.scope}, seq ${event.seq}: ${detail}`,
            ),
          );
        }

        const marked = await this.store.markArchived(event, {
          id: Ulid.generate(),
          objectKey,
          etag: stored.etag,
          sizeBytes: stored.size,
          archivedAt: now,
        });
        if (!marked.ok) return marked;
        if (!marked.value) {
          return Results.fail(
            ProblemFactory.standard.problem(
              "INVALID_STATE_TRANSITION",
              `Archive marker conflict for scope ${event.scope}, seq ${event.seq}.`,
            ),
          );
        }
        archived += 1;
      }

      mayHaveMore = candidates.value.length === this.archivePageSize;
      if (!mayHaveMore) break;
    }

    return Results.ok({ scanned, archived, mayHaveMore });
  }

  async #prunePages(cutoff: number): Promise<Result<{ pruned: number; mayHaveMore: boolean }>> {
    let pruned = 0;
    let mayHaveMore = false;

    for (let page = 0; page < this.pruneMaxPages; page += 1) {
      const candidates = await this.store.listToPrune(cutoff, this.prunePageSize);
      if (!candidates.ok) return candidates;

      for (const event of candidates.value) {
        const deleted = await this.store.pruneEvent(event.id, cutoff);
        if (!deleted.ok) return deleted;
        if (deleted.value) pruned += 1;
      }

      mayHaveMore = candidates.value.length === this.prunePageSize;
      if (!mayHaveMore) break;
    }

    return Results.ok({ pruned, mayHaveMore });
  }
}
