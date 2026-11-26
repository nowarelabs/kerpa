// The undo token for an optimistic write.
//
// `commit()` keeps the rows and clears the undo data. `rollback()` restores the
// exact rows and dirty state captured before the work ran, then wakes views and
// invalidates every tracked query, because the visible data changed again.

import type { EntityStore } from "./EntityStore.js";
import type { StoreTableSnapshot } from "./types.js";

export class OptimisticChange<T> {
  readonly value: T;

  readonly #store: EntityStore;
  readonly #snapshots: Map<string, StoreTableSnapshot>;

  #open = true;

  constructor(store: EntityStore, snapshots: Map<string, StoreTableSnapshot>, value: T) {
    this.#store = store;
    this.#snapshots = snapshots;
    this.value = value;
  }

  get open(): boolean {
    return this.#open;
  }

  /** Keep the optimistic result. */
  commit(): void {
    this.#open = false;
  }

  /** Restore the rows and dirty state from before the optimistic work. */
  rollback(): void {
    if (!this.#open) return;
    this.#open = false;
    this.#store.rollbackOptimistic(this.#snapshots);
  }
}
