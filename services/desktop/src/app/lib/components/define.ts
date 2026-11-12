// Custom-element discovery and registration.
//
// Kerpa elements follow one naming convention: the class name is the tag name
// in kebab case. `KerpaSales` registers as `<kerpa-sales>`, so an app entry
// point never needs to hand-maintain a tag-to-class map.
//
// A class may override `static elementName` when the convention does not fit.
// `defineElement()` is idempotent, which makes registration safe from layouts,
// routers and tests alike.

/** Constructor shape accepted by `defineElement()` and `defineElements()`. */
export type KerpaElementClass = CustomElementConstructor & {
  /** Explicit tag name; defaults to the kebab-cased class name. */
  readonly elementName?: string;
};

/** `KerpaSales` -> `kerpa-sales`, `HTMLThing` -> `html-thing`. */
export function toElementName(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .toLowerCase();
}

/** Tag name for a constructor: its override or the class-name convention. */
export function elementNameOf(ctor: KerpaElementClass): string {
  return ctor.elementName ?? toElementName(ctor.name);
}

/**
 * Register one custom element, unless its tag is already defined.
 *
 * @returns The tag name the element was (or already had been) registered as.
 */
export function defineElement(ctor: KerpaElementClass): string {
  const name = elementNameOf(ctor);
  if (!customElements.get(name)) customElements.define(name, ctor);
  return name;
}

/**
 * Register any number of custom elements through the Kerpa naming convention.
 *
 * @example
 * ```ts
 * defineElements(KerpaEmpty, KerpaApp, KerpaSales);
 * ```
 */
export function defineElements(...classes: readonly KerpaElementClass[]): void {
  for (const ctor of classes) defineElement(ctor);
}
