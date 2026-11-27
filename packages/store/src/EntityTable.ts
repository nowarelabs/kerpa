// One normalized table.
//
// It owns rows, the dirty tracker and row-order iteration. It never notifies
// and never invalidates: `EntityStore` is the only component that decides when
// observers run and which tags a write touches.

import type { EntityDefinition } from "./EntityDefinition.js";
import { DirtyTracker } from "./DirtyTracker.js";
import { StoreError } from "./StoreError.js";
import type { EntityKey, MutationKind, StoreTableSnapshot } from "./types.js";

export class EntityTable<T> {
  readonly definition: EntityDefinition<T>;
  readonly dirty = new DirtyTracker();

  readonly #rows = new Map<EntityKey, T>();
  #cache?: readonly T[];

  constructor(definition: EntityDefinition<T>) {
    this.definition = definition;
  }

  get size(): number {
    return this.#rows.size;
  }

  get(id: EntityKey): T | undefined {
    return this.#rows.get(id);
  }

  has(id: EntityKey): boolean {
    return this.#rows.has(id);
  }

  ids(): EntityKey[] {
    return [...this.#rows.keys()];
  }

  /** Rows in insertion order. The array is cached until the next write. */
  all(): readonly T[] {
    this.#cache ??= [...this.#rows.values()];
    return this.#cache;
  }

  /** Replace a row by identity; `merge` decides whether to combine or replace. */
  upsert(row: T): T {
    const id = this.definition.id(row);
    const current = this.#rows.get(id);
    const next = current === undefined ? row : this.definition.merge(current, row);

    this.#rows.set(id, next);
    this.dirty.mark(id, current === undefined ? "created" : "updated");
    this.#cache = undefined;

    return next;
  }

  /**
   * Replace a row with server truth without making it dirty.
   *
   * Hydration is not a user write: it clears any pending change for that id, so
   * a fetched row cannot be queued back to the server.
   */
  hydrate(row: T): T {
    const id = this.definition.id(row);
    const current = this.#rows.get(id);
    const next = current === undefined ? row : this.definition.merge(current, row);

    this.#rows.set(id, next);
    this.dirty.clear([id]);
    this.#cache = undefined;

    return next;
  }

  /** Shallow-merge `changes` into an existing row. */
  patch(id: EntityKey, changes: Partial<T>): T {
    const current = this.#rows.get(id);
    if (current === undefined) {
      throw new StoreError("MISSING_ROW", `${this.definition.name} has no row ${String(id)}.`);
    }

    const next = { ...current, ...changes } as T;
    this.#rows.set(id, next);
    this.dirty.mark(id, "updated");
    this.#cache = undefined;

    return next;
  }

  /** Drop a row. Missing rows are not an error, so a retry stays idempotent. */
  remove(id: EntityKey): boolean {
    if (!this.#rows.delete(id)) return false;

    this.dirty.mark(id, "removed");
    this.#cache = undefined;

    return true;
  }

  /** Drop every row and mark the removals dirty. */
  clear(): void {
    for (const id of this.#rows.keys()) this.dirty.mark(id, "removed");
    this.#rows.clear();
    this.#cache = undefined;
  }

  /** Replace rows and dirty state with an exact snapshot. */
  restore(snapshot: StoreTableSnapshot<T>): void {
    this.#rows.clear();
    for (const [id, row] of snapshot.rows) this.#rows.set(id, row);

    this.dirty.restore(snapshot.dirty);
    this.#cache = undefined;
  }

  snapshot(): StoreTableSnapshot<T> {
    return {
      rows: [...this.#rows.entries()],
      dirty: this.dirty.snapshot(),
    };
  }

  dirtyEntries(): Array<[EntityKey, MutationKind]> {
    return this.dirty.entries();
  }

  clearDirty(ids?: readonly EntityKey[]): void {
    this.dirty.clear(ids);
  }
}
