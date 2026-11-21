// The runtime assumes browser globals. Tests install linkedom's DOM before any
// test module is evaluated, so `class Foo extends HTMLElement` and
// `customElements.define` see linkedom's registry and constructors.

import { parseHTML } from "linkedom";

const { window } = parseHTML("<!doctype html><html><body></body></html>");

const names = [
  "window",
  "document",
  "customElements",
  "Node",
  "Element",
  "HTMLElement",
  "HTMLTemplateElement",
  "HTMLButtonElement",
  "HTMLSpanElement",
  "HTMLInputElement",
  "HTMLSelectElement",
  "HTMLAnchorElement",
  "HTMLDivElement",
  "HTMLParagraphElement",
  "DocumentFragment",
  "Text",
  "Comment",
  "Event",
  "CustomEvent",
  "EventTarget",
  "DOMException",
  "MutationObserver",
  "history",
  "location",
];

for (const name of names) {
  const value = (window as unknown as Record<string, unknown>)[name];
  if (value !== undefined) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  }
}

for (const name of Object.getOwnPropertyNames(window)) {
  if (!/^HTML[A-Za-z]+Element$/.test(name)) continue;
  const value = (window as unknown as Record<string, unknown>)[name];
  if (value !== undefined) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  }
}
