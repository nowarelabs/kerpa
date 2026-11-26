// A read-only view over one row.
//
// The subscription is narrowed to the row id, so a record view does not wake on
// unrelated writes to the same table. A table restored from a snapshot wakes
// every record, because every row may have changed identity.

import type { Readable } from "@kerpa/core";

import type { EntityStore } from "./EntityStore.js";
import type { StoreEntity } from "./StoreEntity.js";
import type { EntityKey } from "./types.js";

export class EntityRecordView<T> implements Readable<T | undefined> {
  readonly #store: EntityStore;
  readonly #entity: StoreEntity<T>;
  readonly #id: EntityKey;

  constructor(store: EntityStore, entity: StoreEntity<T>, id: EntityKey) {
    this.#store = store;
    this.#entity = entity;
    this.#id = id;
  }

  get data(): T | undefined {
    return this.#entity.get(this.#id);
  }

  subscribe(listener: () => void): () => void {
    return this.#store.subscribe((change) => {
      if (change.entity !== this.#entity.name) return;
      if (change.kind === "restored" || change.ids.includes(this.#id)) listener();
    });
  }
}
