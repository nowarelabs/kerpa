// Base for application shells.
//
// A layout owns a static chrome (bar, sidebar, panel tabs, ...) and one main
// region that hosts views. By convention the main region is marked
// data-ref="main" in the layout template, and views are custom elements whose
// tag is `kerpa-<id>` unless the view declares a `tag`.
//
// Subclasses declare `views`, build the chrome in `onLayoutBuild()`, and call
// `showView()` to switch the visible view. `showView()` only toggles `hidden`,
// so page state, scroll position and focus survive navigation.
//
// @example
// ```ts
// class KerpaApp extends BaseLayout {
//   protected get views() {
//     return [{ id: "sell" }, { id: "sales" }];
//   }
// }
// // <template id="kerpa-app"> contains <div data-ref="main"></div>
// ```

import { BaseComponent } from "../components/base.ts";

export interface LayoutView {
  /** View/route id. */
  id: string;
  /** Custom element tag. Defaults to `kerpa-<id>`. */
  tag?: string;
}

export abstract class BaseLayout extends BaseComponent {
  private activeViewId = "";
  private viewElements = new Map<string, HTMLElement>();

  /** Full-height column, matching the Kerpa shell convention. */
  protected get componentClass(): string {
    return "flex h-dvh w-full flex-col";
  }

  /** data-ref of the region that hosts view elements. */
  protected get mainRef(): string {
    return "main";
  }

  /** Prefix used to derive a view's tag from its id. */
  protected get viewTagPrefix(): string {
    return "kerpa-";
  }

  /** Views hosted by this layout, in mount order. */
  protected get views(): readonly LayoutView[] {
    return [];
  }

  /** Id of the visible view, or "" before the first mount. */
  get activeView(): string {
    return this.activeViewId;
  }

  protected onBuild(): void {
    this.mountViews();
    this.onLayoutBuild();
  }

  protected onUpdate(): void {
    this.onLayoutUpdate();
  }

  /** Wire chrome controls after views are mounted. */
  protected onLayoutBuild(): void {}

  /** Patch chrome on every store change. */
  protected onLayoutUpdate(): void {}

  /** Rebuild the view list inside the main region. */
  protected mountViews(): void {
    this.viewElements.clear();
    const host = this.$<HTMLElement>(`[data-ref="${this.mainRef}"]`);
    if (!host) return;

    const views = this.views;
    if (!views.some((view) => view.id === this.activeViewId)) {
      this.activeViewId = views[0]?.id ?? "";
    }
    host.replaceChildren(
      ...views.map((view) => {
        const el = document.createElement(this.viewTag(view));
        el.dataset.view = view.id;
        el.hidden = view.id !== this.activeViewId;
        this.viewElements.set(view.id, el);
        return el;
      }),
    );
  }

  /** Show a mounted view. Unknown ids are ignored. */
  showView(id: string): void {
    if (!this.viewElements.has(id)) return;
    this.activeViewId = id;
    for (const [viewId, el] of this.viewElements) {
      el.hidden = viewId !== id;
    }
    this.onViewChange(id);
  }

  /** The mounted element for a view id, if any. */
  protected viewElement(id: string): HTMLElement | null {
    return this.viewElements.get(id) ?? null;
  }

  /** Tag for a view; override to change the naming convention. */
  protected viewTag(view: LayoutView): string {
    return view.tag ?? `${this.viewTagPrefix}${view.id}`;
  }

  /** Runs after a new view becomes visible. */
  protected onViewChange(_id: string): void {}
}
