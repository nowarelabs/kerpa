// One atomic group of store writes.
//
// A transaction captures every table up front, suppresses notifications and tag
// invalidation while work runs, then commits one aggregated change per table or
// restores the exact prior state. Nested transactions are rejected: a second
// snapshot would make rollback order ambiguous.

import type { EntityStore } from "./EntityStore.js";
import type { EntityKey, StoreChange, StoreChangeKind, StoreTableSnapshot } from "./types.js";

interface Accumulated {
  kind: StoreChangeKind;
  ids: Set<EntityKey>;
  tags: Set<string>;
}

export class StoreTransaction {
  readonly #store: EntityStore;
  readonly #snapshots: Map<string, StoreTableSnapshot>;
  readonly #changes = new Map<string, Accumulated>();

  #state: "open" | "committed" | "rolled-back" = "open";

  constructor(store: EntityStore, snapshots: Map<string, StoreTableSnapshot>) {
    this.#store = store;
    this.#snapshots = snapshots;
  }

  get open(): boolean {
    return this.#state === "open";
  }

  /** Merge one write into the transaction's per-entity aggregate. */
  record(change: StoreChange): void {
    if (!this.open) return;

    let entry = this.#changes.get(change.entity);
    if (entry === undefined) {
      entry = { kind: change.kind, ids: new Set(), tags: new Set() };
      this.#changes.set(change.entity, entry);
    }

    entry.kind = StoreTransaction.mergeKind(entry.kind, change.kind);
    for (const id of change.ids) entry.ids.add(id);
    for (const tag of change.tags) entry.tags.add(tag);
  }

  commit(): void {
    if (!this.open) return;
    this.#state = "committed";
    this.#store.commitTransaction(this);
  }

  rollback(): void {
    if (!this.open) return;
    this.#state = "rolled-back";
    this.#store.rollbackTransaction(this);
  }

  /** @internal Combined changes, in table order. */
  changes(): StoreChange[] {
    return [...this.#changes.entries()].map(([entity, entry]) => ({
      entity,
      kind: entry.kind,
      ids: [...entry.ids],
      tags: [...entry.tags],
    }));
  }

  /** @internal Exact table state captured before the transaction. */
  snapshots(): Map<string, StoreTableSnapshot> {
    return this.#snapshots;
  }

  private static mergeKind(current: StoreChangeKind, next: StoreChangeKind): StoreChangeKind {
    if (current === "restored" || next === "restored") return "restored";
    if (current === next) return current;
    if (current === "created" && next === "updated") return "created";
    if (current === "updated" && next === "removed") return "removed";
    if (current === "removed" && next === "updated") return "created";
    return next;
  }
}
