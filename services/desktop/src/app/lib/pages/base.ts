// Base for application pages.
//
// A page is the conventional chrome shared by Kerpa module views:
//
//   1. Header          data-ref="header"           (heading/description/action)
//   2. Search toolbar  data-ref="search"           (query/placeholder/label/count/open)
//   3. Tabs            data-ref="tabs"             (options/value, fires tab-change)
//   4. Filter chips    data-ref="filters"          (options/value, fires filter-change)
//   5. Advanced panel  data-ref="adv-filters"      (fields/value, fires filters-change)
//   6. Detail panel    fires panel-close
//
// A page opts into any of these by including the matching data-ref in its
// template. Missing pieces are no-ops, so simple pages ignore the chrome they
// do not use. BasePage wires the events once, keeps the active tab and
// advanced-panel state, and calls `onPageUpdate()` whenever the store changes.
//
// Subclasses implement `onPageUpdate()` and call `syncToolbar()` plus their own
// body/panel rendering. Hooks (`onSearch`, `onTabChange`, ...) default to the
// simple single-tab case and can be overridden for per-tab state.
//
// @example
// ```ts
// class KerpaSales extends BasePage<"orders" | "held"> {
//   protected tab = "orders" as const;
//
//   protected onPageBuild(): void {
//     this.addEventListener("click", (event) => {
//       const id = (event.target as HTMLElement).closest<HTMLElement>("[data-sale]")
//         ?.dataset.sale;
//       if (id) this.selected = id;
//     });
//   }
//
//   protected onPageUpdate(): void {
//     this.syncToolbar({
//       header: { heading: "Sales", description: "Today's orders" },
//       search: { query: this.query, placeholder: "Search receipts" },
//       tabs: {
//         options: [["orders", "Orders"], ["held", "Held"]],
//         value: this.tab,
//       },
//     });
//     this.ref("body").replaceChildren(/* rows */);
//   }
// }
// ```

import { BaseComponent } from "../components/base.ts";
import { PageFilters } from "./filters.ts";

/** Flat string values from an advanced-filter panel. */
export type FilterValue = Record<string, string>;

/** `[value, label]` pairs used by tabs and chips. */
export type PageOptions<TValue extends string = string> = readonly (readonly [
  value: TValue,
  label: string,
])[];

export interface PageHeaderContent {
  heading?: string;
  description?: string;
  /** Pass null to clear the header action. */
  action?: HTMLElement | null;
}

export interface PageSearchState {
  query: string;
  placeholder?: string;
  /** Screen-reader label for the search input. */
  label?: string;
  /** Active-filter count shown beside the action button. */
  count?: number;
}

export interface PageTabsState<TTab extends string = string> {
  options: PageOptions<TTab>;
  value: TTab;
}

export interface PageChipsState {
  options: PageOptions;
  value: string;
}

export interface PageAdvancedState {
  fields: readonly object[];
  value: FilterValue;
}

export interface PageToolbarState<TTab extends string = string> {
  header?: PageHeaderContent;
  search?: PageSearchState;
  tabs?: PageTabsState<TTab>;
  chips?: PageChipsState;
  advanced?: PageAdvancedState;
}

/**
 * The slice of a page-header element BasePage patches. Any element exposing
 * these properties works, including a page-specific header.
 */
interface HeaderControl extends HTMLElement {
  heading: string;
  description: string;
  action: HTMLElement | null;
}

/** The slice of a search-toolbar element BasePage patches. */
interface SearchControl extends HTMLElement {
  query: string;
  placeholder: string;
  searchLabel: string;
  count: number;
  open: boolean;
}

/** The slice of a tabs element BasePage patches. */
interface TabsControl extends HTMLElement {
  options: [string, string][];
  value: string;
}

/** The slice of a filter-chips element BasePage patches. */
interface ChipsControl extends HTMLElement {
  options: [string, string][];
  value: string;
}

/** The slice of an advanced-filters element BasePage patches. */
interface AdvancedControl extends HTMLElement {
  fields: readonly object[];
  value: FilterValue;
}

const detail = <T>(event: Event): T | undefined =>
  event instanceof CustomEvent ? (event.detail as T) : undefined;

const pairs = (options: PageOptions): [string, string][] =>
  options.map(([value, label]) => [value, label]);

export abstract class BasePage<
  TTab extends string = string,
  TState = FilterValue,
> extends BaseComponent {
  /** Active tab id. Subclasses may narrow this to a union. */
  protected tab: TTab = "" as TTab;

  /** Per-tab filter state, created lazily by `createFilters`. */
  private readonly filterStates = new PageFilters<TTab, TState>((tab) =>
    this.createFilters(tab),
  );

  /** Default search state for pages with a single search box. */
  protected query = "";

  /** Default chip state for pages with a single chip row. */
  protected filter = "";

  /** Default advanced-filter state. */
  protected advancedFilters: FilterValue = {};

  /** Whether the advanced-filter panel is expanded. */
  protected advancedOpen = false;

  private advancedSignature = "";

  /** Stable page id derived from the tag name: <kerpa-sales> -> "sales". */
  get pageId(): string {
    return this.tagName.toLowerCase().replace(/^kerpa-/, "");
  }

  /** Pages fill the view area by convention. */
  protected get componentClass(): string {
    return "block h-full";
  }

  /**
   * Typed per-tab filter map. Pages that keep one filter object per tab read
   * and write it through `activeFilters`/`patchFilters`.
   */
  protected get filters(): PageFilters<TTab, TState> {
    return this.filterStates;
  }

  /** Filter state for the currently active tab. */
  protected get activeFilters(): TState {
    return this.filterStates.get(this.tab);
  }

  /**
   * Initial filter state for a tab. Override to type `TState`; the default is
   * an empty object, which suits `FilterValue` pages without per-tab state.
   */
  protected createFilters(_tab: TTab): TState {
    return {} as TState;
  }

  /** Merge into the active tab's filters and call `onFiltersChange`. */
  protected patchFilters(patch: Partial<TState>): TState {
    const next = this.filterStates.patch(this.tab, patch);
    this.onFiltersChange(this.tab, next);
    return next;
  }

  /** Reset the active tab's filters and call `onFiltersChange`. */
  protected resetFilters(): TState {
    const next = this.filterStates.reset(this.tab);
    this.onFiltersChange(this.tab, next);
    return next;
  }

  /** Runs after `patchFilters` or `resetFilters` changes a tab's state. */
  protected onFiltersChange(_tab: TTab, _filters: TState): void {}

  protected onBuild(): void {
    this.wirePage();
    this.onPageBuild();
    this.setAdvancedOpen(this.advancedOpen);
  }

  protected onUpdate(): void {
    this.onPageUpdate();
  }

  /** Render the page from current state. Called after every store change. */
  protected abstract onPageUpdate(): void;

  /** Wire page-specific controls after the shared chrome is wired. */
  protected onPageBuild(): void {}

  /** The detail panel asked to close. Reset selection state here. */
  protected onDetailClose(): void {}

  /** Chips changed. Defaults to storing a single chip value. */
  protected onFilterChange(value: string): void {
    this.filter = value;
  }

  /** Advanced filters changed. Defaults to replacing the filter object. */
  protected onAdvancedFiltersChange(values: FilterValue): void {
    this.advancedFilters = { ...values };
  }

  /** Tabs changed. Defaults to nothing beyond the tab id BasePage sets. */
  protected onTabChange(_tab: TTab): void {}

  /** Search text changed. Defaults to storing a single query. */
  protected onSearch(query: string): void {
    this.query = query;
  }

  /** Search action pressed. Defaults to toggling the advanced panel. */
  protected onSearchAction(): void {
    this.setAdvancedOpen(!this.advancedOpen);
  }

  /** Show or hide the advanced-filter panel and its toolbar state. */
  protected setAdvancedOpen(open: boolean): void {
    this.advancedOpen = open;
    const panel = this.$<HTMLElement>('[data-ref="adv-filters"]');
    if (panel) panel.hidden = !open;
    const search = this.$<SearchControl>('[data-ref="search"]');
    if (search) search.open = open;
  }

  /** Patch every piece of page chrome the page has rendered. */
  protected syncToolbar(state: PageToolbarState<TTab>): void {
    if (state.header) this.syncHeader(state.header);
    if (state.search) this.syncSearch(state.search);
    if (state.tabs) this.syncTabs(state.tabs);
    if (state.chips) this.syncChips(state.chips);
    if (state.advanced) this.syncAdvancedFilters(state.advanced);
  }

  protected syncHeader(content: PageHeaderContent): void {
    const header = this.$<HeaderControl>('[data-ref="header"]');
    if (!header) return;
    if (content.heading !== undefined) header.heading = content.heading;
    if (content.description !== undefined) {
      header.description = content.description;
    }
    if (content.action !== undefined) header.action = content.action;
  }

  protected syncSearch(state: PageSearchState): void {
    this.query = state.query;
    const search = this.$<SearchControl>('[data-ref="search"]');
    if (!search) return;
    search.query = state.query;
    if (state.placeholder !== undefined) search.placeholder = state.placeholder;
    if (state.label !== undefined) search.searchLabel = state.label;
    if (state.count !== undefined) search.count = state.count;
  }

  protected syncTabs(state: PageTabsState<TTab>): void {
    this.tab = state.value;
    const tabs = this.$<TabsControl>('[data-ref="tabs"]');
    if (!tabs) return;
    tabs.options = pairs(state.options);
    tabs.value = state.value;
  }

  protected syncChips(state: PageChipsState): void {
    this.filter = state.value;
    const chips = this.$<ChipsControl>('[data-ref="filters"]');
    if (!chips) return;
    chips.options = pairs(state.options);
    chips.value = state.value;
  }

  /**
   * Patch the advanced-filter panel. Fields are compared by signature so the
   * panel is only rebuilt when the schema changes; values always update.
   */
  protected syncAdvancedFilters(state: PageAdvancedState): void {
    this.advancedFilters = { ...state.value };
    const panel = this.$<AdvancedControl>('[data-ref="adv-filters"]');
    if (!panel) return;
    const signature = JSON.stringify(state.fields);
    if (signature !== this.advancedSignature) {
      this.advancedSignature = signature;
      panel.fields = [...state.fields];
    }
    panel.value = { ...state.value };
  }

  private wirePage(): void {
    this.addEventListener("panel-close", () => {
      this.onDetailClose();
      this.update();
    });

    this.addEventListener("search-change", (event) => {
      const query = detail<{ query?: string }>(event)?.query ?? "";
      this.onSearch(query);
      this.update();
    });

    this.addEventListener("action", () => {
      this.onSearchAction();
      this.update();
    });

    this.addEventListener("tab-change", (event) => {
      const tab = detail<{ value?: string }>(event)?.value ?? "";
      if (!tab || tab === this.tab) return;
      this.tab = tab as TTab;
      this.onTabChange(this.tab);
      this.update();
    });

    this.addEventListener("filter-change", (event) => {
      this.onFilterChange(detail<{ value?: string }>(event)?.value ?? "");
      this.update();
    });

    this.addEventListener("filters-change", (event) => {
      this.onAdvancedFiltersChange(detail<FilterValue>(event) ?? {});
      this.update();
    });

    this.addEventListener("filters-close", () => {
      this.setAdvancedOpen(false);
      this.update();
    });
  }
}
