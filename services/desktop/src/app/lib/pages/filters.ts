// Typed per-tab filter state.
//
// Pages with tabs normally keep one filter object per tab, so switching tabs
// preserves the query, chips and advanced filters of each one. `PageFilters`
// owns that map and leaves the active tab to `BasePage`, which is the single
// source of truth for which tab is showing.
//
// Entries are created lazily by the factory, so unvisited tabs cost nothing and
// every tab starts from the same defaults.
//
// @example
// ```ts
// type SalesTab = "orders" | "held";
// interface SalesFilters { query: string; status: string; }
//
// const filters = new PageFilters<SalesTab, SalesFilters>(() => ({
//   query: "",
//   status: "",
// }));
//
// filters.patch("orders", { query: "inv" });
// filters.get("held");             // its own fresh defaults
// filters.reset("orders");         // back to factory defaults
// ```

/** Creates the initial filter state for a tab. */
export type FilterFactory<TTab extends string, TState> = (tab: TTab) => TState;

export class PageFilters<
  TTab extends string = string,
  TState = Record<string, unknown>,
> {
  private readonly states = new Map<TTab, TState>();

  constructor(
    private readonly create: FilterFactory<TTab, TState>,
    entries?: Iterable<readonly [TTab, TState]>,
  ) {
    if (entries) {
      for (const [tab, state] of entries) this.states.set(tab, state);
    }
  }

  /** Number of tabs that currently hold state. */
  get size(): number {
    return this.states.size;
  }

  /** True when a tab already holds state. */
  has(tab: TTab): boolean {
    return this.states.has(tab);
  }

  /** State for a tab, created from the factory on first access. */
  get(tab: TTab): TState {
    const existing = this.states.get(tab);
    if (existing !== undefined) return existing;

    const created = this.create(tab);
    this.states.set(tab, created);
    return created;
  }

  /** Replace a tab's state. */
  set(tab: TTab, state: TState): TState {
    this.states.set(tab, state);
    return state;
  }

  /** Shallow-merge a partial update into a tab's state. */
  patch(tab: TTab, patch: Partial<TState>): TState {
    const next = Object.assign({}, this.get(tab), patch) as TState;
    this.states.set(tab, next);
    return next;
  }

  /** Replace a tab's state with fresh factory defaults. */
  reset(tab: TTab): TState {
    const next = this.create(tab);
    this.states.set(tab, next);
    return next;
  }

  /** Reset every tab that currently holds state. */
  resetAll(): void {
    for (const tab of this.states.keys()) {
      this.states.set(tab, this.create(tab));
    }
  }

  /** Drop a tab's state so it is recreated lazily. */
  delete(tab: TTab): boolean {
    return this.states.delete(tab);
  }

  /** Drop every tab's state. */
  clear(): void {
    this.states.clear();
  }

  entries(): IterableIterator<[TTab, TState]> {
    return this.states.entries();
  }

  keys(): IterableIterator<TTab> {
    return this.states.keys();
  }

  values(): IterableIterator<TState> {
    return this.states.values();
  }

  [Symbol.iterator](): IterableIterator<[TTab, TState]> {
    return this.states.entries();
  }
}
