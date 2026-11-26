// A read-only array view over one entity.
//
// The array reference is stable until a write touches the table, so a
// `BaseSelector` built on this view can memoize by identity instead of
// recomputing on every notification.

import type { Readable } from "@kerpa/core";

import type { EntityStore } from "./EntityStore.js";
import type { StoreEntity } from "./StoreEntity.js";

export class EntityView<T> implements Readable<readonly T[]> {
  readonly #store: EntityStore;
  readonly #entity: StoreEntity<T>;

  constructor(store: EntityStore, entity: StoreEntity<T>) {
    this.#store = store;
    this.#entity = entity;
  }

  get data(): readonly T[] {
    return this.#entity.all();
  }

  subscribe(listener: () => void): () => void {
    return this.#store.subscribe((change) => {
      if (change.entity === this.#entity.name) listener();
    });
  }
}
