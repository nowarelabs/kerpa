// Base element: light DOM so Tailwind utilities and design tokens apply everywhere.
// Subclasses implement build() once and update() on every store change.
//
// build() owns the DOM structure and runs once; update() must only patch the
// nodes it names with data-ref, never rewrite this.innerHTML. Re-serializing the
// subtree on every store change destroys focus, scroll position and selection,
// so keep the shell static and mutate refs in place.
//
// Static shells live as <template id="..."> in src/index.html and are cloned in
// build() with useTemplate(); write markup as real HTML, not in a TS string.

import type { IStore } from "../../../shared/types.ts";
import { store } from "../store";

export class KerpaElement extends HTMLElement {
  live = true;
  private _ready = false;
  private _h?: () => void;
  private _refs = new Map<string, HTMLElement>();

  connectedCallback(): void {
    if (!this._ready) {
      this._ready = true;
      this.build?.();
    }
    this.update?.();
    if (this.live) {
      this._h = () => this.update?.();
      store.addEventListener("change", this._h);
    }
  }

  disconnectedCallback(): void {
    if (this._h) store.removeEventListener("change", this._h);
  }

  build?(): void;

  update?(): void;

  /** The application store this element reads from. */
  protected get store(): IStore {
    return store;
  }

  $<T extends Element = Element>(sel: string): T | null {
    return this.querySelector<T>(sel);
  }

  $$<T extends Element = Element>(sel: string): T[] {
    return [...this.querySelectorAll<T>(sel)];
  }

  /** Look up (and cache) a node marked data-ref="name" for targeted updates. */
  ref(name: string): HTMLElement {
    const cached = this._refs.get(name);
    if (cached) return cached;
    const el = this.querySelector<HTMLElement>(`[data-ref="${name}"]`);
    if (!el)
      throw new Error(
        `<${this.tagName.toLowerCase()}> is missing data-ref="${name}"`,
      );
    this._refs.set(name, el);
    return el;
  }

  /** Replace this element's children with a clone of the <template id="...">. */
  useTemplate(id: string): void {
    const tpl = document.getElementById(id);
    if (!(tpl instanceof HTMLTemplateElement))
      throw new Error(`missing <template id="${id}">`);
    this._refs.clear();
    this.replaceChildren(tpl.content.cloneNode(true));
    customElements.upgrade(this);
  }
}
