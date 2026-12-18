// Durable staging for desktop sync.
//
// The web app upserts the latest state of a shared entity (or a feed item)
// here so a desktop app can pull it when online. Each key is unique per entity,
// so repeated edits replace the pending record instead of piling up
// duplicates. When the desktop acknowledges a pull, `pulled_at` is stamped;
// `sunset` then deletes acknowledged records so the online copy can be freed.

import type { Database } from "./Database.js";
import { Results } from "./Results.js";
import type { Result } from "./types.js";

export interface StagingEntry {
  id: string;
  kind: string;
  noteId: string | null;
  payload: unknown;
  createdAt: number;
  updatedAt: number;
  pulledAt: number | null;
}

export interface StagingPage {
  entries: StagingEntry[];
  pending: number;
  pulled: number;
  total: number;
  hasMore: boolean;
  nextOffset: number;
}

export interface StagingCounts {
  pending: number;
  pulled: number;
  total: number;
}

interface StagingRow {
  id: string;
  kind: string;
  noteId: string | null;
  payload: string;
  createdAt: number;
  updatedAt: number;
  pulledAt: number | null;
}

function parsePayload(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export class StagingStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  async upsert(input: {
    id: string;
    kind: string;
    noteId?: string | null;
    payload: unknown;
    now?: number;
  }): Promise<Result<void>> {
    const now = input.now ?? Date.now();
    const written = await this.#db.run(
      "INSERT INTO staging_entries (id, kind, note_id, payload, created_at, updated_at, pulled_at, sunset_at) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL) ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, note_id = excluded.note_id, payload = excluded.payload, updated_at = CASE WHEN staging_entries.kind = excluded.kind AND staging_entries.payload = excluded.payload THEN staging_entries.updated_at ELSE excluded.updated_at END, pulled_at = CASE WHEN staging_entries.kind = excluded.kind AND staging_entries.payload = excluded.payload THEN staging_entries.pulled_at ELSE NULL END, sunset_at = NULL",
      [input.id, input.kind, input.noteId ?? null, JSON.stringify(input.payload), now, now],
    );
    if (!written.ok) return written;
    return Results.ok(undefined);
  }

  async stageDeleted(
    id: string,
    payload: unknown,
    options: { prefix?: string; now?: number } = {},
  ): Promise<Result<void>> {
    const prefix = options.prefix ?? "note";
    const now = options.now ?? Date.now();
    const removed = await this.#db.run("DELETE FROM staging_entries WHERE id = ?", [
      `${prefix}:${id}`,
    ]);
    if (!removed.ok) return removed;
    return this.upsert({
      id: `delete:${id}`,
      kind: `${prefix}.deleted`,
      noteId: id,
      payload,
      now,
    });
  }

  async remove(id: string): Promise<Result<void>> {
    const removed = await this.#db.run("DELETE FROM staging_entries WHERE id = ?", [id]);
    if (!removed.ok) return removed;
    return Results.ok(undefined);
  }

  async counts(): Promise<Result<StagingCounts>> {
    const row = await this.#db.get<{ total: number; pulled: number }>(
      "SELECT COUNT(*) AS total, SUM(CASE WHEN pulled_at IS NOT NULL THEN 1 ELSE 0 END) AS pulled FROM staging_entries WHERE sunset_at IS NULL",
    );
    if (!row.ok) return row;
    const total = row.value?.total ?? 0;
    const pulled = row.value?.pulled ?? 0;
    return Results.ok({ pending: total - pulled, pulled, total });
  }

  async page(input?: { limit?: number; offset?: number }): Promise<Result<StagingPage>> {
    const limit = clampLimit(input?.limit, 20);
    const offset = clampOffset(input?.offset);
    const rows = await this.#db.all<StagingRow>(
      "SELECT id, kind, note_id AS noteId, payload, created_at AS createdAt, updated_at AS updatedAt, pulled_at AS pulledAt FROM staging_entries WHERE sunset_at IS NULL ORDER BY updated_at DESC, id ASC LIMIT ? OFFSET ?",
      [limit, offset],
    );
    if (!rows.ok) return rows;
    const counts = await this.counts();
    if (!counts.ok) return counts;
    const entries = rows.value.map((row) => ({
      id: row.id,
      kind: row.kind,
      noteId: row.noteId ?? null,
      payload: parsePayload(row.payload),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      pulledAt: row.pulledAt ?? null,
    }));
    const nextOffset = offset + entries.length;
    return Results.ok({
      entries,
      ...counts.value,
      hasMore: nextOffset < counts.value.total,
      nextOffset,
    });
  }

  async markPulled(ids: readonly string[], now = Date.now()): Promise<Result<number>> {
    let changed = 0;
    for (const id of ids) {
      const written = await this.#db.run(
        "UPDATE staging_entries SET pulled_at = ? WHERE id = ? AND pulled_at IS NULL",
        [now, id],
      );
      if (!written.ok) return written;
      changed += written.value.changes;
    }
    return Results.ok(changed);
  }

  async markAllPulled(now = Date.now()): Promise<Result<number>> {
    const written = await this.#db.run(
      "UPDATE staging_entries SET pulled_at = ? WHERE pulled_at IS NULL",
      [now],
    );
    if (!written.ok) return written;
    return Results.ok(written.value.changes);
  }

  async sunset(before = Date.now()): Promise<Result<number>> {
    const written = await this.#db.run(
      "DELETE FROM staging_entries WHERE pulled_at IS NOT NULL AND pulled_at <= ?",
      [before],
    );
    if (!written.ok) return written;
    return Results.ok(written.value.changes);
  }
}

function clampLimit(value: unknown, fallback: number): number {
  const limit = Number(value);
  if (!Number.isFinite(limit)) return fallback;
  return Math.min(100, Math.max(1, Math.trunc(limit)));
}

function clampOffset(value: unknown): number {
  const offset = Number(value);
  if (!Number.isFinite(offset)) return 0;
  return Math.max(0, Math.trunc(offset));
}
