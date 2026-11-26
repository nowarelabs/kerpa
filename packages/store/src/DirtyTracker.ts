// Which rows still need a server write.
//
// The tracker stores the smallest fact that matters: for each row, whether it
// was created, updated or removed since the last drain. Reverting a row to its
// starting state removes the entry entirely, so a no-op optimistic edit never
// reaches the queue.

import type { EntityKey, MutationKind } from "./types.js";

export class DirtyTracker {
  readonly #entries = new Map<EntityKey, MutationKind>();

  get size(): number {
    return this.#entries.size;
  }

  /** Record a write, collapsing create/update/remove into the net effect. */
  mark(id: EntityKey, kind: MutationKind): void {
    const current = this.#entries.get(id);

    if (current === undefined) {
      this.#entries.set(id, kind);
      return;
    }

    if (current === "created") {
      if (kind === "updated") return;
      if (kind === "removed") {
        this.#entries.delete(id);
        return;
      }
    }

    if (current === "updated" && kind === "updated") return;

    if (current === "removed") {
      this.#entries.set(id, kind === "removed" ? "removed" : "created");
      return;
    }

    this.#entries.set(id, kind);
  }

  kind(id: EntityKey): MutationKind | undefined {
    return this.#entries.get(id);
  }

  entries(): Array<[EntityKey, MutationKind]> {
    return [...this.#entries.entries()];
  }

  clear(ids?: readonly EntityKey[]): void {
    if (ids === undefined) {
      this.#entries.clear();
      return;
    }
    for (const id of ids) this.#entries.delete(id);
  }

  snapshot(): Array<[EntityKey, MutationKind]> {
    return this.entries();
  }

  restore(snapshot: readonly [EntityKey, MutationKind][]): void {
    this.#entries.clear();
    for (const [id, kind] of snapshot) this.#entries.set(id, kind);
  }
}
