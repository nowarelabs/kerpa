// In-memory `OutboxStore` implementation for unit tests and local prototyping.

import { ProblemFactory, Results, type Result } from "@kerpa/backend";

import { OutboxAppender, type OutboxEntryInput } from "./OutboxAppender.js";
import type {
  ArchiveRecord,
  OutboxStore,
  SyncBacklogEntry,
  SyncCursor,
  SyncEvent,
  SyncPage,
  SyncStatus,
} from "./types.js";

interface StoredEvent extends SyncEvent {
  archivedAt?: number;
  pruned?: boolean;
}

export class MemoryOutboxStore implements OutboxStore {
  readonly #events: StoredEvent[] = [];
  readonly #cursors = new Map<string, SyncCursor>();
  readonly #archives = new Map<string, ArchiveRecord>();
  #seq = 0;

  append(input: OutboxEntryInput): SyncEvent {
    const record = OutboxAppender.build(input);
    this.#seq += 1;
    const event: StoredEvent = {
      id: record.id,
      scope: record.scope,
      seq: this.#seq,
      entityType: record.entityType,
      entityId: record.entityId,
      op: record.op,
      payload: input.data,
      createdAt: record.createdAt,
    };
    this.#events.push(event);
    return event;
  }

  async readPage(scope: string, peer: string, limit: number): Promise<Result<SyncPage>> {
    const cursor = this.#getCursor(scope, peer);
    const matching = this.#events.filter(
      (e) => e.scope === scope && e.seq > cursor.lastSeq && !e.pruned,
    );
    const slice = matching.slice(0, limit);
    const lastSeq = slice.length > 0 ? slice[slice.length - 1]!.seq : cursor.lastSeq;
    return Results.ok({
      scope,
      peer,
      fromSeq: cursor.lastSeq,
      lastSeq,
      events: slice,
      hasMore: matching.length > limit,
      readAt: Date.now(),
    });
  }

  async ack(scope: string, peer: string, lastSeq: number): Promise<Result<SyncCursor>> {
    if (!Number.isInteger(lastSeq) || lastSeq < 0) {
      return Results.fail(
        ProblemFactory.standard.problem(
          "VALIDATION_ERROR",
          "lastSeq must be a non-negative integer.",
        ),
      );
    }

    const headSeq = this.#headSeq(scope);
    if (lastSeq > headSeq) {
      return Results.fail(
        ProblemFactory.standard.problem(
          "VALIDATION_ERROR",
          `Cannot acknowledge ${lastSeq} beyond the current head ${headSeq} for ${scope}.`,
        ),
      );
    }

    const cursor = this.#getCursor(scope, peer);
    const updated: SyncCursor = {
      scope,
      peer,
      lastSeq: Math.max(cursor.lastSeq, lastSeq),
      lastError: null,
      updatedAt: Date.now(),
    };
    this.#cursors.set(this.#cursorKey(scope, peer), updated);
    return Results.ok(updated);
  }

  async fail(scope: string, peer: string, error: string): Promise<Result<SyncCursor>> {
    const cursor = this.#getCursor(scope, peer);
    const updated: SyncCursor = {
      scope,
      peer,
      lastSeq: cursor.lastSeq,
      lastError: error,
      updatedAt: Date.now(),
    };
    this.#cursors.set(this.#cursorKey(scope, peer), updated);
    return Results.ok(updated);
  }

  async status(scope: string, peer: string): Promise<Result<SyncStatus>> {
    const cursor = this.#cursors.get(this.#cursorKey(scope, peer));
    const lastSeq = cursor?.lastSeq ?? 0;
    const scopeEvents = this.#events.filter((e) => e.scope === scope);
    const headSeq = scopeEvents.length > 0 ? scopeEvents[scopeEvents.length - 1]!.seq : 0;
    const backlog = scopeEvents.filter((e) => e.seq > lastSeq).length;
    return Results.ok({
      scope,
      peer,
      lastSeq,
      headSeq,
      backlog,
      lastError: cursor?.lastError ?? null,
      updatedAt: cursor?.updatedAt ?? null,
    });
  }

  async backlog(): Promise<Result<SyncBacklogEntry[]>> {
    const scopes = new Set(this.#events.map((e) => e.scope));
    const entries: SyncBacklogEntry[] = [];
    for (const scope of scopes) {
      const peers = new Set<string>();
      for (const cursor of this.#cursors.values()) {
        if (cursor.scope === scope) peers.add(cursor.peer);
      }
      for (const peer of peers) {
        const st = await this.status(scope, peer);
        if (st.ok && st.value.backlog > 0) {
          entries.push({
            scope,
            peer,
            backlog: st.value.backlog,
            lastError: st.value.lastError,
          });
        }
      }
    }
    return Results.ok(entries);
  }

  async listToArchive(limit: number): Promise<Result<SyncEvent[]>> {
    const ackedByScope = new Map<string, number>();
    for (const cursor of this.#cursors.values()) {
      const prev = ackedByScope.get(cursor.scope) ?? 0;
      ackedByScope.set(cursor.scope, Math.max(prev, cursor.lastSeq));
    }

    const candidates = this.#events
      .filter((e) => {
        const acked = ackedByScope.get(e.scope) ?? 0;
        return e.seq <= acked && e.archivedAt === undefined;
      })
      .slice(0, limit);

    return Results.ok(candidates);
  }

  async markArchived(event: SyncEvent, record: ArchiveRecord): Promise<Result<boolean>> {
    if (this.#archives.has(event.id)) return Results.ok(false);
    this.#archives.set(event.id, record);
    const target = this.#events.find((e) => e.id === event.id);
    if (target) target.archivedAt = record.archivedAt;
    return Results.ok(true);
  }

  async listToPrune(cutoff: number, limit: number): Promise<Result<SyncEvent[]>> {
    const candidates = this.#events
      .filter((e) => e.archivedAt !== undefined && e.archivedAt <= cutoff && !e.pruned)
      .slice(0, limit);
    return Results.ok(candidates);
  }

  async pruneEvent(id: string, cutoff: number): Promise<Result<boolean>> {
    const target = this.#events.find((e) => e.id === id);
    if (!target || target.archivedAt === undefined || target.archivedAt > cutoff || target.pruned) {
      return Results.ok(false);
    }
    target.pruned = true;
    target.payload = null;
    return Results.ok(true);
  }

  #getCursor(scope: string, peer: string): SyncCursor {
    return (
      this.#cursors.get(this.#cursorKey(scope, peer)) ?? {
        scope,
        peer,
        lastSeq: 0,
        lastError: null,
        updatedAt: 0,
      }
    );
  }

  #headSeq(scope: string): number {
    return this.#events.reduce(
      (head, event) => (event.scope === scope ? Math.max(head, event.seq) : head),
      0,
    );
  }

  #cursorKey(scope: string, peer: string): string {
    return JSON.stringify([scope, peer]);
  }
}
