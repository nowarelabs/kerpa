// Declarative rendering.
//
// Markup lives in `<template id="...">` in index.html. TypeScript supplies a
// plain data model and the binder applies it to cloned nodes through data-bind
// directives, so no component builds HTML strings.
//
// Directives (comma-separated in one data-bind attribute):
//   data-bind="name"               -> textContent = name
//   data-bind="icon:html"          -> innerHTML = icon   (app-controlled markup only)
//   data-bind="id:attr:data-id"    -> setAttribute('data-id', id)   (null/false removes)
//   data-bind="value:prop:value"   -> el.value = value
//   data-bind="active:show"        -> el.hidden = !active
//   data-bind="open:class:rotate-180" -> classList.toggle('rotate-180', open)
//   data-bind="width:style:width"  -> el.style.setProperty('width', width)
//
// Lists:
//   data-each="items" data-item="kerpa-row"               -> one clone per item
//   data-each="items" data-item="kerpa-row" data-key="id" -> keyed (nodes reused)
// or call patchList(host, 'kerpa-row', items, 'id') from TypeScript.

export type Model = Record<string, unknown>;

export type Op = "text" | "html" | "attr" | "prop" | "show" | "class" | "style";
const OPS: readonly Op[] = [
  "text",
  "html",
  "attr",
  "prop",
  "show",
  "class",
  "style",
];

export interface Directive {
  path: string;
  op: Op;
  arg?: string;
}

/** The slice of Element the binder touches, so it can be unit-tested headless. */
export interface BindTarget {
  textContent: string | null;
  hidden: boolean | "until-found";
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  classList: { toggle(name: string, force?: boolean): boolean };
  style: { setProperty(name: string, value: string): void };
  [key: string]: unknown;
}

/** Parse `"name, qty:prop:value, active:show"` into directives. Pure. */
export function parseBind(spec: string): Directive[] {
  return spec
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      const [path, rawOp, ...rest] = part.split(":");
      if (rawOp && !OPS.includes(rawOp as Op))
        throw new Error(`unknown data-bind op "${rawOp}" in "${spec}"`);
      return {
        path,
        op: (rawOp as Op) ?? "text",
        arg: rest.join(":") || undefined,
      };
    });
}

/** Resolve a dotted path against a model. Pure. */
export function readPath(model: Model, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (acc, key) => (acc == null ? undefined : (acc as Model)[key]),
      model,
    );
}

/** Apply one directive to a target. Pure (works on any BindTarget). */
export function applyDirective(
  el: BindTarget,
  d: Directive,
  model: Model,
): void {
  const v = readPath(model, d.path);
  switch (d.op) {
    case "text":
      el.textContent = v == null ? "" : String(v);
      break;
    case "html":
      (el as unknown as { innerHTML: string }).innerHTML =
        v == null ? "" : String(v);
      break;
    case "show":
      el.hidden = !v;
      break;
    case "class":
      if (d.arg) el.classList.toggle(d.arg, !!v);
      break;
    case "attr":
      if (d.arg) {
        if (v == null || v === false) el.removeAttribute(d.arg);
        else el.setAttribute(d.arg, v === true ? "" : String(v));
      }
      break;
    case "prop":
      if (d.arg) el[d.arg] = v;
      break;
    case "style":
      if (d.arg && v != null) el.style.setProperty(d.arg, String(v));
      break;
  }
}

/** Apply a whole `data-bind` spec to a target. Pure. */
export function applyBind(el: BindTarget, spec: string, model: Model): void {
  for (const d of parseBind(spec)) applyDirective(el, d, model);
}

/** Parse `maxlength="40" inputmode="tel"` into attribute pairs. Pure. */
export function parseAttrs(attrs: string): [string, string][] {
  const out: [string, string][] = [];
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*"([^"]*)")?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrs))) out.push([m[1], m[2] ?? ""]);
  return out;
}

// --- DOM --------------------------------------------------------------------

const templates = new Map<string, HTMLTemplateElement>();

export function template(id: string): HTMLTemplateElement {
  let t = templates.get(id);
  if (!t) {
    const found = document.getElementById(id);
    if (!(found instanceof HTMLTemplateElement))
      throw new Error(`missing <template id="${id}">`);
    templates.set(id, (t = found));
  }
  return t;
}

/** Clone the single element child of a template. */
export function clone(id: string): HTMLElement {
  const first = template(id).content.firstElementChild;
  if (!(first instanceof HTMLElement))
    throw new Error(`<template id="${id}"> has no element child`);
  return first.cloneNode(true) as HTMLElement;
}

/** Clone a template and apply a model. */
export function render(id: string, model: Model = {}): HTMLElement {
  const el = clone(id);
  bind(el, model);
  return el;
}

/** One clone per item, as a fragment. */
export function list(id: string, items: Model[]): DocumentFragment {
  const frag = document.createDocumentFragment();
  frag.append(...items.map((item) => render(id, item)));
  return frag;
}

const keyPath = (el: Element): string | null =>
  el instanceof HTMLElement ? (el.dataset.keyValue ?? null) : null;

/** Fill a host with one clone per item, reusing existing nodes when `key` is given. */
function fill(
  host: HTMLElement,
  id: string,
  items: Model[],
  key?: string,
): void {
  if (!key) {
    host.replaceChildren(...items.map((item) => render(id, item)));
    return;
  }
  const existing = new Map<string, HTMLElement>();
  for (const child of Array.from(host.children)) {
    const k = keyPath(child);
    if (k != null) existing.set(k, child as HTMLElement);
  }
  host.replaceChildren(
    ...items.map((item) => {
      const k = String(readPath(item, key) ?? "");
      const found = existing.get(k);
      if (found) {
        bind(found, item);
        return found;
      }
      const made = render(id, item);
      made.dataset.keyValue = k;
      return made;
    }),
  );
}

/** Apply a model to an existing (already-cloned) subtree. */
export function bind(root: Element, model: Model): void {
  const nodes: Element[] = [root, ...root.querySelectorAll("*")];
  for (const node of nodes) {
    const spec = (node as HTMLElement).dataset?.bind;
    if (spec) applyBind(node as unknown as BindTarget, spec, model);
  }
  for (const node of nodes) {
    const host = node as HTMLElement;
    if (host.dataset?.each) {
      const items =
        (readPath(model, host.dataset.each) as Model[] | undefined) ?? [];
      fill(host, host.dataset.item!, items, host.dataset.key);
    }
  }
}

/** Replace a host's children with item elements, reusing nodes by key when given. */
export function patchList(
  host: Element,
  id: string,
  items: Model[],
  key?: string,
): void {
  fill(host as HTMLElement, id, items, key);
}
