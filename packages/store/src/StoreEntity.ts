// The public handle for one entity.
//
// A handle is the only object application code needs: it reads rows, writes
// through the store (so tag invalidation and transactions stay correct), and
// exposes memoized views and selectors. The underlying `EntityTable` stays an
// implementation detail of `EntityStore`.

import type { EntityDefinition } from "./EntityDefinition.js";
import { EntityTable } from "./EntityTable.js";
import { EntityRecordView } from "./EntityRecordView.js";
import { EntitySelector } from "./EntitySelector.js";
import { EntityView } from "./EntityView.js";
import type { EntityStore } from "./EntityStore.js";
import type { EntityKey, MutationKind, StoreChange, StoreTableSnapshot } from "./types.js";

export class StoreEntity<T> {
  readonly definition: EntityDefinition<T>;

  readonly #store: EntityStore;
  readonly #table: EntityTable<T>;

  constructor(store: EntityStore, definition: EntityDefinition<T>) {
    this.definition = definition;
    this.#store = store;
    this.#table = new EntityTable(definition);
  }

  get name(): string {
    return this.definition.name;
  }

  get size(): number {
    return this.#table.size;
  }

  get(id: EntityKey): T | undefined {
    return this.#table.get(id);
  }

  has(id: EntityKey): boolean {
    return this.#table.has(id);
  }

  ids(): EntityKey[] {
    return this.#table.ids();
  }

  all(): readonly T[] {
    return this.#table.all();
  }

  /** Replace a row by identity, marking it dirty and invalidating its tags. */
  upsert(row: T): T {
    const id = this.definition.id(row);
    const current = this.#table.get(id);
    const saved = this.#table.upsert(row);

    this.#store.record(
      this.#change(current === undefined ? "created" : "updated", [id], [current, saved]),
    );

    return saved;
  }

  /**
   * Apply server truth without enqueueing a write.
   *
   * A query fetches rows and hydrates them here. A row with a pending local
   * change is skipped, so a refetch cannot revert an optimistic edit or
   * resurrect a pending delete. Pass `{ force: true }` when the server has
   * just confirmed that write and its row must replace the optimistic one.
   * Applied rows become clean, and views and tags update exactly as they would
   * for an ordinary write.
   */
  hydrate(rows: readonly T[], options: { force?: boolean } = {}): readonly T[] {
    if (rows.length === 0) return [];

    const saved: T[] = [];
    const ids: EntityKey[] = [];

    for (const row of rows) {
      const id = this.definition.id(row);
      if (options.force !== true && this.#table.dirty.kind(id) !== undefined) continue;

      const current = this.#table.hydrate(row);
      saved.push(current);
      ids.push(id);
    }

    if (ids.length > 0) this.#store.record(this.#change("updated", ids, saved));

    return saved;
  }

  /** Shallow-merge fields into a row; a missing row is a programmer error. */
  patch(id: EntityKey, changes: Partial<T>): T {
    const current = this.#table.get(id);
    const saved = this.#table.patch(id, changes);

    this.#store.record(this.#change("updated", [id], [current, saved]));

    return saved;
  }

  /** Drop a row. Removing an absent row is a no-op, so retries are safe. */
  remove(id: EntityKey): boolean {
    const current = this.#table.get(id);
    if (!this.#table.remove(id)) return false;

    this.#store.record(this.#change("removed", [id], [current]));

    return true;
  }

  /** Drop every row, recording each removal. */
  clear(): void {
    const rows = this.#table.all();
    if (rows.length === 0) return;

    this.#store.record(this.#change("removed", this.#table.ids(), rows));
    this.#table.clear();
  }

  dirty(): Array<{ entity: string; id: EntityKey; kind: MutationKind }> {
    return this.#table.dirtyEntries().map(([id, kind]) => ({ entity: this.name, id, kind }));
  }

  clearDirty(ids?: readonly EntityKey[]): void {
    this.#table.clearDirty(ids);
  }

  /** A live, read-only array of every row. */
  view(): EntityView<T> {
    return new EntityView(this.#store, this);
  }

  /** A live, read-only row by identity. */
  record(id: EntityKey): EntityRecordView<T> {
    return new EntityRecordView(this.#store, this, id);
  }

  /** A memoized projection over every row. */
  select<R>(project: (rows: readonly T[]) => R): EntitySelector<T, R> {
    return new EntitySelector(this.view(), project);
  }

  /** @internal Snapshot used by `EntityStore`. */
  snapshot(): StoreTableSnapshot<T> {
    return this.#table.snapshot();
  }

  /** @internal Restore used by `EntityStore`. */
  restore(snapshot: StoreTableSnapshot<T>): void {
    this.#table.restore(snapshot);
  }

  #change(
    kind: MutationKind,
    ids: readonly EntityKey[],
    rows: ReadonlyArray<T | undefined>,
  ): StoreChange {
    const tags = new Set<string>();
    for (const row of rows) {
      if (row === undefined) continue;
      for (const tag of this.definition.tags(row)) tags.add(tag);
    }

    return { entity: this.name, kind, ids, tags: [...tags] };
  }
}
