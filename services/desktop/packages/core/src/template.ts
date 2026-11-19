// Runtime side of the template contract.
//
// The mapper owns types and validation; this file owns application. It reads a
// template's directives once per DOM root, then patches slots, bindings and
// keyed lists in place. The template markup is never re-serialized, so focus,
// scroll position and text selection survive every update.
//
// Lists render child custom elements, not cloned row markup. `data-item` names
// the element to create, `data-key` names the stable field on its data, and the
// parent only assigns `el.data = item`. Existing instances are moved, never
// recreated, so their effects, controllers and focus are preserved.

/** DOM update operations the mapper permits in `data-bind`. */
export type BindingOperation = "text" | "show" | "attr" | "prop" | "class" | "style" | "html";

const OPERATIONS = new Set<BindingOperation>([
  "text",
  "show",
  "attr",
  "prop",
  "class",
  "style",
  "html",
]);

interface SlotDirective {
  node: Element;
  field: string;
}

interface BindingDirective {
  node: Element;
  field: string;
  operation: BindingOperation;
  target?: string;
}

interface ListDirective {
  container: Element;
  field: string;
  item: string;
  key: string;
}

interface Directives {
  slots: SlotDirective[];
  bindings: BindingDirective[];
  lists: ListDirective[];
}

/** Stable key per rendered row, kept out of the row's public contract. */
const rowKeys = new WeakMap<Element, string>();

interface RowElement extends Element {
  data?: unknown;
}

/**
 * One template file's runtime behavior.
 *
 * Subclasses normally only supply the template element. Override `patch()` for
 * formatting or DOM work the directives cannot express, and call
 * `super.patch(root, data)` first so standard slots, bindings and lists still
 * apply.
 */
export class BaseTemplate<TData = unknown> {
  readonly template: HTMLTemplateElement;
  readonly #directives = new WeakMap<ParentNode, Directives>();

  constructor(template: HTMLTemplateElement) {
    if (!template || template.tagName.toLowerCase() !== "template") {
      throw new Error("BaseTemplate requires an HTMLTemplateElement");
    }
    this.template = template;
  }

  get id(): string {
    return this.template.id;
  }

  get html(): string {
    return this.template.outerHTML;
  }

  /** A fresh, unpopulated clone of the template content. */
  clone(): DocumentFragment {
    return this.template.content.cloneNode(true) as DocumentFragment;
  }

  /** A populated fragment for initial mount, dialogs, SSR or tests. */
  render(data: TData): DocumentFragment {
    const fragment = this.clone();
    this.patch(fragment, data);
    return fragment;
  }

  /** Render once into an existing container. */
  mount(container: Element, data: TData): void {
    container.appendChild(this.render(data));
  }

  /**
   * Surgically update an existing subtree.
   *
   * `root` may be the element host or a cloned fragment. Directives are read
   * from the template once per root and cached; nested custom elements are not
   * descended into, so a row's own slots can never be patched with its parent's
   * data.
   */
  patch(root: ParentNode, data: TData): void {
    const directives = this.#read(root);
    const values = data as Record<string, unknown>;

    for (const slot of directives.slots) {
      slot.node.textContent = this.format(values[slot.field]);
    }

    for (const binding of directives.bindings) {
      this.#apply(binding, values[binding.field]);
    }

    for (const list of directives.lists) {
      this.#reconcile(list, values[list.field]);
    }
  }

  /** Default text formatting for `data-slot` and bare `data-bind` values. */
  protected format(value: unknown): string {
    return textValue(value);
  }

  #read(root: ParentNode): Directives {
    const cached = this.#directives.get(root);
    if (cached) return cached;

    const directives: Directives = { slots: [], bindings: [], lists: [] };
    const id = this.id || this.template.outerHTML.slice(0, 64);

    for (const node of root.querySelectorAll("*")) {
      if (insideNestedComponent(node, root)) continue;

      if (node.hasAttribute("data-slot")) {
        const raw = node.getAttribute("data-slot") ?? "";
        const field = raw.split(":")[0]?.trim() ?? "";
        if (!field) throw new Error(`<template id="${id}"> has an empty data-slot`);

        // A binding owns presentation for this node; the slot only declares the
        // contract. This keeps `data-slot="qty:number" data-bind="qty:show"`
        // from writing "2" into the node before hiding it.
        if (!node.hasAttribute("data-bind")) directives.slots.push({ node, field });
      }

      if (node.hasAttribute("data-bind")) {
        for (const binding of parseBindings(node.getAttribute("data-bind") ?? "", id)) {
          directives.bindings.push({ node, ...binding });
        }
      }

      if (node.hasAttribute("data-each")) {
        const field = node.getAttribute("data-each")?.trim() ?? "";
        const item = node.getAttribute("data-item")?.trim() ?? "";
        const key = node.getAttribute("data-key")?.trim() ?? "";

        if (!field) throw new Error(`<template id="${id}"> has an empty data-each`);
        if (!item) {
          throw new Error(`<template id="${id}"> data-each="${field}" requires data-item`);
        }
        if (!key) {
          throw new Error(`<template id="${id}"> data-each="${field}" requires data-key`);
        }

        directives.lists.push({ container: node, field, item, key });
      }
    }

    this.#directives.set(root, directives);
    return directives;
  }

  #apply(binding: BindingDirective, value: unknown): void {
    const { node, operation, target } = binding;

    switch (operation) {
      case "text":
        node.textContent = this.format(value);
        return;

      case "show":
        (node as HTMLElement).hidden = !value;
        return;

      case "attr":
        if (value === null || value === undefined || value === false) {
          node.removeAttribute(target!);
        } else {
          node.setAttribute(target!, this.format(value));
        }
        return;

      case "prop":
        (node as unknown as Record<string, unknown>)[target!] = value;
        return;

      case "class":
        node.classList.toggle(target!, Boolean(value));
        return;

      case "style": {
        const style = (node as HTMLElement).style;
        if (value === null || value === undefined || value === false) {
          style.removeProperty(target!);
        } else {
          style.setProperty(target!, this.format(value));
        }
        return;
      }

      case "html":
        node.innerHTML = this.format(value);
        return;
    }
  }

  #reconcile(list: ListDirective, value: unknown): void {
    const items = Array.isArray(value) ? (value as unknown[]) : [];
    const container = list.container;
    const tag = list.item;

    if (!customElements.get(tag)) {
      throw new Error(
        `data-each="${list.field}" renders <${tag}>, but that element is not defined; ` +
          `call BaseElement.define() during startup`,
      );
    }

    const existing = new Map<string, Element>();
    for (const child of Array.from(container.children)) {
      const key = rowKeys.get(child);
      if (key === undefined) child.remove();
      else existing.set(key, child);
    }

    const seen = new Set<string>();

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index] as Record<string, unknown>;
      const rawKey = item?.[list.key];
      if (rawKey === null || rawKey === undefined) {
        throw new Error(
          `data-each="${list.field}" item ${index} is missing data-key field "${list.key}"`,
        );
      }

      const key = keyValue(rawKey);
      if (seen.has(key)) {
        throw new Error(`data-each="${list.field}" has duplicate key "${key}"`);
      }
      seen.add(key);

      let row = existing.get(key);
      if (!row) {
        row = document.createElement(tag);
        rowKeys.set(row, key);
      }

      if ((row as RowElement).data !== item) {
        (row as RowElement).data = item;
      }

      const reference = container.children[index] ?? null;
      if (reference !== row) {
        const moveBefore = (
          container as Element & { moveBefore?: typeof Node.prototype.insertBefore }
        ).moveBefore;

        // moveBefore preserves state for already-connected rows (including
        // iframes and focus). insertBefore is the universally supported path.
        if (row.isConnected && typeof moveBefore === "function") {
          try {
            moveBefore.call(container, row, reference);
            continue;
          } catch {
            // Fall through to insertBefore when moveBefore rejects the move.
          }
        }
        container.insertBefore(row, reference);
      }
    }

    for (const [key, row] of existing) {
      if (!seen.has(key)) {
        rowKeys.delete(row);
        row.remove();
      }
    }
  }
}

/** String form for slot text: primitives directly, objects as JSON. */
function textValue(value: unknown): string {
  if (value === null || value === undefined) return "";

  switch (typeof value) {
    case "string":
      return value;
    case "number":
    case "bigint":
    case "boolean":
      return String(value);
    case "symbol":
      return value.toString();
    case "function":
      return value.name;
    case "object":
      return JSON.stringify(value);
    default:
      return "";
  }
}

/** String form for a key field; keys are normally strings or numbers. */
function keyValue(value: unknown): string {
  return typeof value === "object" && value !== null ? JSON.stringify(value) : textValue(value);
}

/** Parse `name, qty:show, id:attr:data-id` into binding directives. */
function parseBindings(raw: string, id: string): Omit<BindingDirective, "node">[] {
  const bindings: Omit<BindingDirective, "node">[] = [];

  for (const entry of raw.split(",")) {
    const expression = entry.trim();
    if (!expression) continue;

    const [field, operation, ...rest] = expression.split(":").map((part) => part.trim());
    if (!field) throw new Error(`<template id="${id}"> has a binding without a field`);

    if (!operation) {
      bindings.push({ field, operation: "text" });
      continue;
    }

    if (!OPERATIONS.has(operation as BindingOperation)) {
      throw new Error(`<template id="${id}"> has unknown binding operation "${operation}"`);
    }

    const name = operation as BindingOperation;
    const target = rest.length > 0 ? rest.join(":") : undefined;

    if (name !== "text" && name !== "show" && name !== "html" && !target) {
      throw new Error(`<template id="${id}"> binding "${expression}" requires a target`);
    }

    bindings.push({ field, operation: name, target });
  }

  return bindings;
}

/**
 * True when `node` sits inside a custom element between itself and `root`.
 * Directives inside a nested component belong to that component's template.
 */
function insideNestedComponent(node: Element, root: ParentNode): boolean {
  let parent = node.parentElement;

  while (parent) {
    if (parent === root) return false;
    if (parent.tagName.includes("-")) return true;
    parent = parent.parentElement;
  }

  return false;
}
