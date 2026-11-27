// The normalized store.
//
// It owns one `StoreEntity` per definition, the tag registry, the listener set
// and the single active transaction. Every write funnels through `record`, so
// notification and invalidation order is identical whether the write came from
// a screen, a queue flush or a snapshot restore.

import type { BaseQuery } from "@kerpa/core";

import type { EntityDefinition } from "./EntityDefinition.js";
import { OptimisticChange } from "./OptimisticChange.js";
import { StoreEntity } from "./StoreEntity.js";
import { StoreError } from "./StoreError.js";
import { StoreSnapshot } from "./StoreSnapshot.js";
import { StoreTransaction } from "./StoreTransaction.js";
import { TagRegistry } from "./TagRegistry.js";
import type { DirtyEntry, StoreChange, StoreSnapshotData, StoreTableSnapshot } from "./types.js";

export interface StoreOptions {
  /** Share a registry with other writers, or let the store own one. */
  tags?: TagRegistry;
  /** Clock used for snapshot timestamps; tests can pin it. */
  now?: () => number;
}

export class EntityStore {
  readonly tags: TagRegistry;

  readonly #entities = new Map<string, StoreEntity<unknown>>();
  readonly #listeners = new Set<(change: StoreChange) => void>();
  readonly #now: () => number;

  #transaction?: StoreTransaction;

  constructor(options: StoreOptions = {}) {
    this.tags = options.tags ?? new TagRegistry();
    this.#now = options.now ?? (() => Date.now());
  }

  /** Register a definition and return its write handle. */
  define<T>(definition: EntityDefinition<T>): StoreEntity<T> {
    if (this.#entities.has(definition.name)) {
      throw new StoreError("DUPLICATE_ENTITY", `Entity ${definition.name} is already defined.`);
    }

    const entity = new StoreEntity(this, definition);
    this.#entities.set(definition.name, entity as StoreEntity<unknown>);
    return entity;
  }

  /** A previously defined handle, narrowed by the caller. */
  entity<T>(name: string): StoreEntity<T> | undefined {
    return this.#entities.get(name) as StoreEntity<T> | undefined;
  }

  entities(): StoreEntity<unknown>[] {
    return [...this.#entities.values()];
  }

  names(): string[] {
    return [...this.#entities.keys()];
  }

  get size(): number {
    let size = 0;
    for (const entity of this.#entities.values()) size += entity.size;
    return size;
  }

  get inTransaction(): boolean {
    return this.#transaction !== undefined;
  }

  /** Run `work` atomically: commit on return, roll back on throw. */
  transaction<T>(work: () => T): T {
    const transaction = this.begin();
    try {
      const value = work();
      transaction.commit();
      return value;
    } catch (error) {
      transaction.rollback();
      throw error;
    }
  }

  begin(): StoreTransaction {
    if (this.#transaction !== undefined) {
      throw new StoreError("NESTED_TRANSACTION", "A store transaction is already open.");
    }

    const transaction = new StoreTransaction(this, this.captureTables());
    this.#transaction = transaction;
    return transaction;
  }

  /**
   * Apply `work` immediately and return a token that can undo it.
   *
   * The UI sees the change at once, and `rollback()` restores the exact prior
   * rows and dirty state. Use one optimistic change at a time.
   */
  optimistic<T>(work: () => T): OptimisticChange<T> {
    if (this.#transaction !== undefined) {
      throw new StoreError(
        "TRANSACTION_ACTIVE",
        "An optimistic change cannot start inside a transaction.",
      );
    }

    const snapshots = this.captureTables();
    try {
      return new OptimisticChange(this, snapshots, work());
    } catch (error) {
      this.rollbackOptimistic(snapshots);
      throw error;
    }
  }

  /** Subscribe to every write, including transaction commits and restores. */
  subscribe(listener: (change: StoreChange) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Tag a query so `invalidate()` reaches it through any store write. */
  track<Q extends BaseQuery<unknown>>(query: Q, tags: readonly string[]): Q {
    return this.tags.track(query, tags);
  }

  untrack(query: BaseQuery<unknown>): void {
    this.tags.untrack(query);
  }

  /** Invalidate by tag without a write, for server-pushed events. */
  invalidate(tags: readonly string[]): number {
    return this.tags.invalidate(tags);
  }

  invalidateAll(): number {
    return this.tags.invalidateAll();
  }

  dirty(): DirtyEntry[] {
    return this.entities().flatMap((entity) => entity.dirty());
  }

  /**
   * Clear all dirty state, or exactly the entries that were confirmed.
   *
   * Passing `store.dirty()` entries is the safe way to drain a confirmation:
   * ids are scoped to their entity, so the same id in two tables cannot be
   * cleared by accident.
   */
  clearDirty(entries?: readonly DirtyEntry[]): void {
    if (entries === undefined) {
      for (const entity of this.#entities.values()) entity.clearDirty();
      return;
    }

    for (const entry of entries) {
      this.#entities.get(entry.entity)?.clearDirty([entry.id]);
    }
  }

  /** A serialisable snapshot of every table, including dirty state. */
  snapshot(): StoreSnapshotData {
    return StoreSnapshot.capture(this, this.#now());
  }

  /** Replace tables present in `data`; unknown entities are ignored. */
  restore(data: StoreSnapshotData): void {
    if (this.#transaction !== undefined) {
      throw new StoreError("TRANSACTION_ACTIVE", "A snapshot cannot be restored in a transaction.");
    }

    const snapshot = StoreSnapshot.validate(data);
    const touched: string[] = [];

    for (const entity of this.#entities.values()) {
      const table = snapshot.entities[entity.name];
      if (table === undefined) continue;
      entity.restore(table);
      touched.push(entity.name);
    }

    for (const entity of this.#entities.values()) {
      if (!touched.includes(entity.name)) continue;
      this.emit({
        entity: entity.name,
        kind: "restored",
        ids: entity.ids(),
        tags: [],
      });
    }

    this.tags.invalidateAll();
  }

  clear(): void {
    this.transaction(() => {
      for (const entity of this.#entities.values()) entity.clear();
    });
  }

  /** @internal Called by `StoreEntity` for every successful write. */
  record(change: StoreChange): void {
    if (this.#transaction !== undefined) {
      this.#transaction.record(change);
      return;
    }

    this.emit(change);
  }

  /** @internal Called by `StoreTransaction.commit()`. */
  commitTransaction(transaction: StoreTransaction): void {
    if (this.#transaction !== transaction) {
      throw new StoreError("STALE_TRANSACTION", "This transaction is no longer active.");
    }

    this.#transaction = undefined;
    for (const change of transaction.changes()) this.emit(change);
  }

  /** @internal Called by `StoreTransaction.rollback()`. */
  rollbackTransaction(transaction: StoreTransaction): void {
    if (this.#transaction !== transaction) {
      throw new StoreError("STALE_TRANSACTION", "This transaction is no longer active.");
    }

    this.#transaction = undefined;
    this.applySnapshots(transaction.snapshots());
  }

  /** @internal Called by `OptimisticChange.rollback()`. */
  rollbackOptimistic(snapshots: Map<string, StoreTableSnapshot>): void {
    this.applySnapshots(snapshots);
  }

  private applySnapshots(snapshots: Map<string, StoreTableSnapshot>): void {
    for (const [name, snapshot] of snapshots) {
      this.#entities.get(name)?.restore(snapshot);
    }

    for (const entity of this.#entities.values()) {
      this.emit({
        entity: entity.name,
        kind: "restored",
        ids: entity.ids(),
        tags: [],
      });
    }

    this.tags.invalidateAll();
  }

  private captureTables(): Map<string, StoreTableSnapshot> {
    const snapshots = new Map<string, StoreTableSnapshot>();
    for (const entity of this.#entities.values()) snapshots.set(entity.name, entity.snapshot());
    return snapshots;
  }

  private emit(change: StoreChange): void {
    if (change.tags.length > 0) this.tags.invalidate(change.tags);
    for (const listener of Array.from(this.#listeners)) listener(change);
  }
}
