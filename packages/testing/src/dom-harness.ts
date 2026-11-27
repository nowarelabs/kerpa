// Lightweight DOM test harness backed by linkedom.
//
// Installs browser globals (`window`, `document`, `customElements`, `HTMLElement`,
// `CustomEvent`, etc.) on demand so `@kerpa/core` elements can be mounted,
// updated, and torn down in Node or Vitest without a browser process.

import { parseHTML } from "linkedom";

export interface MountedElement<T extends Element = HTMLElement> {
  element: T;
  /** Wait for `@kerpa/core` microtask-batched updates to settle. */
  flush(): Promise<void>;
  /** Dispatch a typed or native event on the mounted element. */
  dispatch(event: Event): boolean;
  /** Remove the element from the document and trigger `disconnectedCallback`. */
  unmount(): void;
}

const INSTALLED_KEYS = [
  "window",
  "document",
  "customElements",
  "HTMLElement",
  "Element",
  "Node",
  "Event",
  "CustomEvent",
  "HTMLTemplateElement",
  "DocumentFragment",
  "MutationObserver",
] as const;

export class DomHarness {
  readonly window: ReturnType<typeof parseHTML>;
  readonly document: Document;
  readonly container: HTMLElement;
  readonly #previous = new Map<string, unknown>();
  #installed = false;

  constructor(html = "<!doctype html><html><body></body></html>") {
    this.window = parseHTML(html);
    this.document = this.window.document as unknown as Document;
    this.container = this.document.body;
  }

  /** Install linkedom globals onto `globalThis` so custom elements can register and mount. */
  install(): this {
    if (this.#installed) return this;

    for (const key of INSTALLED_KEYS) {
      const target = globalThis as Record<string, unknown>;
      if (key in target) this.#previous.set(key, target[key]);
      target[key] = (this.window as unknown as Record<string, unknown>)[key];
    }
    this.#installed = true;
    return this;
  }

  /** Restore any globals that existed before `install()`. */
  dispose(): void {
    this.container.replaceChildren();
    if (!this.#installed) return;

    const target = globalThis as Record<string, unknown>;
    for (const key of INSTALLED_KEYS) {
      if (this.#previous.has(key)) {
        target[key] = this.#previous.get(key);
      } else {
        delete target[key];
      }
    }
    this.#previous.clear();
    this.#installed = false;
  }

  /** Mount an element by tag name or instance into the test container. */
  mount<T extends HTMLElement>(
    tagOrElement: string | T,
    props?: Partial<T>,
  ): MountedElement<T> {
    this.install();

    const element = (
      typeof tagOrElement === "string"
        ? this.document.createElement(tagOrElement)
        : tagOrElement
    ) as T;

    if (props) Object.assign(element, props);
    this.container.appendChild(element);

    return {
      element,
      flush: () => flushUpdates(element),
      dispatch: (event: Event) => element.dispatchEvent(event),
      unmount: () => {
        element.remove();
      },
    };
  }

  /** Register a `<template>` element in `document.body` so `BaseTemplate` or lookups can find it. */
  addTemplate(id: string, innerHtml: string): HTMLTemplateElement {
    this.install();
    const tpl = this.document.createElement("template");
    tpl.id = id;
    tpl.innerHTML = innerHtml;
    this.document.body.appendChild(tpl);
    return tpl;
  }

  /** Query a single descendant inside the test container. */
  query<T extends Element = HTMLElement>(selector: string): T | null {
    return this.container.querySelector(selector) as T | null;
  }
}

async function flushUpdates(element: Element): Promise<void> {
  const maybe = element as Element & { updateComplete?: Promise<void> };
  if (maybe.updateComplete) {
    await maybe.updateComplete;
  }
  await Promise.resolve();
}
