// Ordered id lists stored in one Durable Object.
//
// Every collection in a workspace (home feed, people, notifications, threads)
// is an instance of this store. Entries are added idempotently and pages are
// ordered by rank so a new item lands at the top.

import type { Database } from "./Database.js";
import { ProblemFactory } from "./ProblemFactory.js";
import { Results } from "./Results.js";
import type { Result } from "./types.js";

export interface IndexPage {
  ids: string[];
  total: number;
  hasMore: boolean;
  nextOffset: number;
}

export interface CollectionStoreOptions {
  db: Database;
  now?: () => number;
  entriesTable?: string;
  metaTable?: string;
}

export class CollectionStore {
  readonly #db: Database;
  readonly #now: () => number;
  readonly #entries: string;
  readonly #meta: string;

  constructor(options: CollectionStoreOptions) {
    this.#db = options.db;
    this.#now = options.now ?? (() => Date.now());
    this.#entries = options.entriesTable ?? "index_entries";
    this.#meta = options.metaTable ?? "index_meta";
  }

  async seed(ids: readonly string[]): Promise<Result<void>> {
    const seeded = await this.#db.get<{ value: string }>(
      `SELECT value FROM "${this.#meta}" WHERE key = ?`,
      ["seeded"],
    );
    if (!seeded.ok) return seeded;
    if (seeded.value) return Results.ok(undefined);

    const statements = ids.map((itemId, index) => ({
      sql: `INSERT OR IGNORE INTO "${this.#entries}" (item_id, rank, hidden) VALUES (?, ?, 0)`,
      args: [itemId, 10_000 - index * 10] as unknown[],
    }));
    statements.push({
      sql: `INSERT OR REPLACE INTO "${this.#meta}" (key, value) VALUES (?, ?)`,
      args: ["seeded", "1"],
    });
    const written = await this.#db.batch(statements as Array<{ sql: string; args: never[] }>);
    if (!written.ok) return written;
    return Results.ok(undefined);
  }

  async page(input?: { limit?: number; offset?: number }): Promise<Result<IndexPage>> {
    const limit = clampLimit(input?.limit, 20);
    const offset = clampOffset(input?.offset);
    const rows = await this.#db.all<{ itemId: string }>(
      `SELECT item_id AS itemId FROM "${this.#entries}" WHERE hidden = 0 ORDER BY rank DESC, item_id ASC LIMIT ? OFFSET ?`,
      [limit, offset],
    );
    if (!rows.ok) return rows;
    const count = await this.#db.get<{ total: number }>(
      `SELECT COUNT(*) AS total FROM "${this.#entries}" WHERE hidden = 0`,
    );
    if (!count.ok) return count;
    const ids = rows.value.map((row) => row.itemId);
    const total = count.value?.total ?? 0;
    const nextOffset = offset + ids.length;
    return Results.ok({ ids, total, hasMore: nextOffset < total, nextOffset });
  }

  async all(): Promise<Result<string[]>> {
    const rows = await this.#db.all<{ itemId: string }>(
      `SELECT item_id AS itemId FROM "${this.#entries}" WHERE hidden = 0 ORDER BY rank DESC, item_id ASC`,
    );
    if (!rows.ok) return rows;
    return Results.ok(rows.value.map((row) => row.itemId));
  }

  async add(itemId: string): Promise<Result<void>> {
    if (!itemId) {
      return Results.fail(
        ProblemFactory.standard.problem("VALIDATION_ERROR", "An index entry needs an id."),
      );
    }
    const existing = await this.#db.get<{ itemId: string }>(
      `SELECT item_id AS itemId FROM "${this.#entries}" WHERE item_id = ?`,
      [itemId],
    );
    if (!existing.ok) return existing;
    if (existing.value) return Results.ok(undefined);
    const top = await this.#db.get<{ rank: number | null }>(
      `SELECT MAX(rank) AS rank FROM "${this.#entries}"`,
    );
    if (!top.ok) return top;
    const written = await this.#db.run(
      `INSERT OR IGNORE INTO "${this.#entries}" (item_id, rank, hidden) VALUES (?, ?, 0)`,
      [itemId, (top.value?.rank ?? 0) + 10],
    );
    if (!written.ok) return written;
    return Results.ok(undefined);
  }

  async remove(itemId: string): Promise<Result<boolean>> {
    const written = await this.#db.run(
      `DELETE FROM "${this.#entries}" WHERE item_id = ?`,
      [itemId],
    );
    if (!written.ok) return written;
    return Results.ok(written.value.changes > 0);
  }

  async hide(itemId: string): Promise<Result<boolean>> {
    const written = await this.#db.run(
      `UPDATE "${this.#entries}" SET hidden = 1 WHERE item_id = ?`,
      [itemId],
    );
    if (!written.ok) return written;
    return Results.ok(written.value.changes > 0);
  }

  /** Internal clock, exposed for generated helpers that stamp metadata. */
  now(): number {
    return this.#now();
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
