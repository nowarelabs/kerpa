// Generic storage operations for one Durable Object entity row.
//
// Generated entity objects are thin classes around `EntityStore`. The store
// owns the SQL plan, codec handling, idempotent create, revision bumps and
// one-time seeding, so a generated DO class and a handwritten policy module
// never repeat that plumbing.

import type { Database } from "./Database.js";
import { ProblemFactory } from "./ProblemFactory.js";
import { Planner } from "./Planner.js";
import { Results } from "./Results.js";
import { TableCodecs } from "./TableCodecs.js";
import type { TableMeta } from "./table.js";
import type { Result } from "./types.js";

export interface EntityStoreOptions {
  db: Database;
  table: TableMeta;
  /** The logical row id (the part after the final colon of the DO name). */
  id: string;
  planner?: Planner;
  now?: () => number;
  /** Column bumped when an update changes a value. */
  revisionColumn?: string;
  /** Column refreshed on every change when the table metadata does not set it. */
  updatedAtColumn?: string;
}

const SEEDS_TABLE = `CREATE TABLE IF NOT EXISTS _kerpa_seeds (
  key TEXT PRIMARY KEY,
  seeded_at INTEGER NOT NULL
)`;

export class EntityStore {
  readonly db: Database;
  readonly table: TableMeta;
  readonly planner: Planner;
  readonly id: string;
  readonly now: () => number;
  readonly revisionColumn?: string;
  readonly updatedAtColumn?: string;

  constructor(options: EntityStoreOptions) {
    this.db = options.db;
    this.table = options.table;
    this.id = options.id;
    this.now = options.now ?? (() => Date.now());
    this.planner = options.planner ?? new Planner({ now: this.now });
    this.revisionColumn = options.revisionColumn;
    this.updatedAtColumn = options.updatedAtColumn;
  }

  async state<T = Record<string, unknown>>(): Promise<Result<T | null>> {
    const plan = this.planner.byPrimaryKeyPlan(this.table, this.id);
    if (!plan.ok) return plan;
    const found = await this.db.get<Record<string, unknown>>(plan.value.sql, plan.value.args);
    if (!found.ok) return found;
    return Results.ok(found.value ? TableCodecs.decodeRow<T>(this.table, found.value) : null);
  }

  /**
   * Inserts a row. With `ignore`, an existing row with the same primary key is
   * returned unchanged, which makes client-supplied ids idempotent.
   */
  async create<T = Record<string, unknown>>(
    input: unknown,
    options: { ignore?: boolean } = {},
  ): Promise<Result<T>> {
    const plan = this.planner.insertPlan(this.table, input);
    if (!plan.ok) return plan;
    const sql = options.ignore
      ? plan.value.sql.replace(/^INSERT INTO\b/i, "INSERT OR IGNORE INTO")
      : plan.value.sql;
    const saved = await this.db.get<Record<string, unknown>>(sql, plan.value.args);
    if (!saved.ok) return saved;
    if (saved.value) return Results.ok(TableCodecs.decodeRow<T>(this.table, saved.value));
    if (options.ignore) {
      const existing = await this.state<T>();
      if (!existing.ok) return existing;
      if (existing.value !== null) return Results.ok(existing.value);
    }
    return Results.fail(
      ProblemFactory.standard.problem("INTERNAL_ERROR", "The insert did not return a row."),
    );
  }

  /**
   * Applies a partial patch. An unchanged patch returns the current row without
   * touching storage; a revision column is bumped only when a value changes.
   */
  async update<T = Record<string, unknown>>(patch: unknown): Promise<Result<T | null>> {
    if (typeof patch !== "object" || patch === null || Array.isArray(patch)) {
      const plan = this.planner.updatePlan(this.table, this.id, patch);
      return plan.ok ? Results.ok(null) : plan;
    }

    const current = await this.state<Record<string, unknown>>();
    if (!current.ok) return current;
    if (current.value === null) return Results.ok(null);

    const normalised = this.planner.normaliseRow(
      this.table,
      patch as Record<string, unknown>,
    );
    if (!normalised.ok) return normalised;

    const changed: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(normalised.value)) {
      if (value === undefined) continue;
      if (sameEncoded(this.table, key, current.value[key], value)) continue;
      changed[key] = value;
    }

    if (Object.keys(changed).length === 0) {
      return Results.ok(current.value as T);
    }

    if (
      this.revisionColumn !== undefined &&
      changed[this.revisionColumn] === undefined &&
      this.table.columns.includes(this.revisionColumn)
    ) {
      changed[this.revisionColumn] = Number(current.value[this.revisionColumn] ?? 0) + 1;
    }
    if (
      this.updatedAtColumn !== undefined &&
      changed[this.updatedAtColumn] === undefined &&
      this.table.updatedAt === undefined &&
      this.table.columns.includes(this.updatedAtColumn)
    ) {
      changed[this.updatedAtColumn] = this.now();
    }

    const plan = this.planner.updatePlan(this.table, this.id, changed);
    if (!plan.ok) return plan;
    const saved = await this.db.get<Record<string, unknown>>(plan.value.sql, plan.value.args);
    if (!saved.ok) return saved;
    if (!saved.value) return Results.ok(null);
    return Results.ok(TableCodecs.decodeRow<T>(this.table, saved.value));
  }

  /** Deletes the row and returns its last state, or null when absent. */
  async delete<T = Record<string, unknown>>(): Promise<Result<T | null>> {
    const current = await this.state<T>();
    if (!current.ok) return current;
    if (current.value === null) return Results.ok(null);
    const plan = this.planner.deletePlan(this.table, this.id);
    if (!plan.ok) return plan;
    const removed = await this.db.run(plan.value.sql, plan.value.args);
    if (!removed.ok) return removed;
    return Results.ok(current.value);
  }

  /** Flips a boolean flag and adjusts an optional counter column. */
  async toggle<T = Record<string, unknown>>(
    flagColumn: string,
    countColumn?: string,
  ): Promise<Result<T | null>> {
    const current = await this.state<Record<string, unknown>>();
    if (!current.ok) return current;
    if (current.value === null) return Results.ok(null);

    const next = !Boolean(current.value[flagColumn]);
    const patch: Record<string, unknown> = { [flagColumn]: next };
    if (countColumn !== undefined) {
      const currentCount = Number(current.value[countColumn] ?? 0);
      patch[countColumn] = Math.max(0, currentCount + (next ? 1 : -1));
    }
    return this.update<T>(patch);
  }

  /**
   * Inserts seed rows once, guarded by a durable flag. Existing rows are left
   * alone (`INSERT OR IGNORE`) so a seed never overwrites user edits.
   */
  async seed(rows: readonly Record<string, unknown>[], flagKey: string): Promise<Result<void>> {
    const created = await this.db.exec(SEEDS_TABLE);
    if (!created.ok) return created;
    const done = await this.db.get<{ key: string }>(
      "SELECT key FROM _kerpa_seeds WHERE key = ?",
      [flagKey],
    );
    if (!done.ok) return done;
    if (done.value) return Results.ok(undefined);

    const statements: Array<{ sql: string; args: unknown[] }> = [];
    for (const row of rows) {
      const plan = this.planner.insertPlan(this.table, row);
      if (!plan.ok) return plan;
      statements.push({
        sql: plan.value.sql.replace(/^INSERT INTO\b/i, "INSERT OR IGNORE INTO"),
        args: plan.value.args,
      });
    }
    statements.push({
      sql: "INSERT OR REPLACE INTO _kerpa_seeds (key, seeded_at) VALUES (?, ?)",
      args: [flagKey, this.now()],
    });
    const written = await this.db.batch(statements as Array<{ sql: string; args: never[] }>);
    if (!written.ok) return written;
    return Results.ok(undefined);
  }
}

function sameEncoded(
  table: TableMeta,
  column: string,
  current: unknown,
  next: unknown,
): boolean {
  if (current === next) return true;
  const left = TableCodecs.encode(table, column, current);
  const right = TableCodecs.encode(table, column, next);
  if (left === right) return true;
  if (typeof left === "object" || typeof right === "object") {
    return JSON.stringify(left) === JSON.stringify(right);
  }
  return false;
}

/** Context passed to a created-once entity policy module. */
export interface EntityPolicyContext {
  readonly db: Database;
  readonly table: TableMeta;
  readonly planner: Planner;
  readonly store: EntityStore;
  readonly id: string;
  readonly ctx: import("./SqlStorageClient.js").DurableObjectStateLike;
  readonly now: () => number;
}
