// Which queries care about which tags.
//
// The registry never fetches. It calls `BaseQuery.invalidate()`, so the next
// `ensure()` refetches through whatever transport the query already owns. That
// keeps the store independent of the network and lets a query be invalidated by
// a mutation that never went through this store at all.

import type { BaseQuery } from "@kerpa/core";

export class TagRegistry {
  readonly #byQuery = new Map<BaseQuery<unknown>, Set<string>>();
  readonly #byTag = new Map<string, Set<BaseQuery<unknown>>>();

  get size(): number {
    return this.#byQuery.size;
  }

  /** Attach tags to a query, replacing any previous tags. */
  track<Q extends BaseQuery<unknown>>(query: Q, tags: readonly string[]): Q {
    this.untrack(query);

    const set = new Set(tags);
    this.#byQuery.set(query, set);

    for (const tag of set) {
      let queries = this.#byTag.get(tag);
      if (queries === undefined) {
        queries = new Set();
        this.#byTag.set(tag, queries);
      }
      queries.add(query);
    }

    return query;
  }

  untrack(query: BaseQuery<unknown>): void {
    const tags = this.#byQuery.get(query);
    if (tags === undefined) return;

    for (const tag of tags) {
      const queries = this.#byTag.get(tag);
      if (queries === undefined) continue;
      queries.delete(query);
      if (queries.size === 0) this.#byTag.delete(tag);
    }

    this.#byQuery.delete(query);
  }

  tagsFor(query: BaseQuery<unknown>): readonly string[] {
    return [...(this.#byQuery.get(query) ?? [])];
  }

  /** Invalidate every query tagged with any of `tags`; returns the count. */
  invalidate(tags: readonly string[]): number {
    const queries = new Set<BaseQuery<unknown>>();
    for (const tag of tags) {
      for (const query of this.#byTag.get(tag) ?? []) queries.add(query);
    }

    for (const query of queries) query.invalidate();
    return queries.size;
  }

  /** Invalidate every tracked query, used when a snapshot is replaced. */
  invalidateAll(): number {
    const queries = [...this.#byQuery.keys()];
    for (const query of queries) query.invalidate();
    return queries.length;
  }

  clear(): void {
    this.#byQuery.clear();
    this.#byTag.clear();
  }
}
