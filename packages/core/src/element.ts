// The custom-element foundation.
//
// One connection owns one template stamp, one ref cache, one set of conventional
// listeners, and one ordered attachment list. Updates are microtask-batched and
// patch in place; they never re-serialize the Light DOM.
//
// The class deliberately keeps the lifecycle in the base and the application in
// the subclass: `build()` runs once, `update()` patches, and `willUpdate()` can
// derive or clamp synchronous state before an update is queued.

import {
  type Attachment,
  type BaseController,
  type BaseEffect,
  type EffectLike,
  toEffect,
} from "./effect.js";
import { BaseEvent, validateEmits, type EventConstructor } from "./events.js";
import { BaseTemplate } from "./template.js";

/** Converter used by one `static attrs` declaration. */
export type AttributeType<T = unknown> =
  | StringConstructor
  | NumberConstructor
  | BooleanConstructor
  | ((value: string | null) => T);

/** One entry of `static attrs`. */
export interface AttributeOptions<T = unknown> {
  /** Parse rule. Defaults to `String`. */
  type?: AttributeType<T>;
  /** Attribute name. Defaults to the kebab-case property name. */
  attr?: string;
  /** Reflect property writes back into the attribute. */
  reflect?: boolean;
  /** Value used when the attribute is absent. */
  default?: T;
}

/** One entry of `static props`. */
export interface PropertyOptions<T = unknown> {
  /** Default value, or a factory for per-instance values. */
  default?: T | (() => T);
}

export type AttributeMap = Record<string, AttributeOptions<any>>;
export type PropertyMap = Record<string, PropertyOptions<any>>;

/** `static on` handler: a method name or an inline listener. */
export type EventHandler = string | ((event: Event) => void);

/** `static on` map: event type (or `keydown:Escape`) to handler. */
export type EventMap = Record<string, EventHandler>;

/** Static shape the runtime reads from an element class. */
export interface ElementStatics {
  tag?: string;
  template?: BaseTemplate<any>;
  emits?: readonly EventConstructor<any>[];
  attrs?: AttributeMap;
  props?: PropertyMap;
  on?: EventMap;
  observedAttributes?: string[];
}

export type ElementConstructor = (new () => HTMLElement) & ElementStatics;

const INSTALLED = Symbol("kerpa.accessor");
const installedClasses = new WeakSet<Function>();

type ChangeSet = ReadonlySet<string>;

/**
 * Base class for every Kerpa custom element.
 *
 * @typeParam TData - the template's generated `*Data` contract.
 * @typeParam TRefs - the template's generated `*Refs` contract.
 */
export abstract class BaseElement<
  TData = unknown,
  TRefs = Record<string, HTMLElement>,
> extends HTMLElement {
  /** Custom-element tag. Defaults to `static template.id`. */
  static tag?: string;
  /** The template instance stamped on first connection. */
  static template?: BaseTemplate<any>;
  /** Every outbound event; `emit()` rejects anything not listed. */
  static emits?: readonly EventConstructor<any>[];
  /** Attribute-backed reactive properties. */
  static attrs?: AttributeMap;
  /** JavaScript-only reactive properties. */
  static props?: PropertyMap;
  /** Declarative bubbled-event and keyboard-shortcut map. */
  static on?: EventMap;

  static get observedAttributes(): string[] {
    const attrs = (this as unknown as ElementStatics).attrs;
    if (!attrs) return [];
    return Object.entries(attrs).map(([name, options]) => attributeName(name, options));
  }

  /**
   * Register a class idempotently.
   *
   * Both `BaseElement.define(KerpaCounter)` and `KerpaCounter.define()` work.
   * Registration validates `static emits` and installs declared accessors.
   */
  static define(ctor?: ElementConstructor): string {
    const target = (ctor ?? this) as unknown as ElementConstructor;
    const statics = target as ElementStatics;

    validateEmits(target.name || "element", statics.emits);
    BaseElement.#install(target);

    const templateId = statics.template?.id;
    const tag = statics.tag ?? templateId;

    if (!tag) {
      throw new Error(`${target.name}: declare static tag or static template`);
    }
    if (statics.tag && templateId && statics.tag !== templateId) {
      throw new Error(
        `${target.name}: static tag "${statics.tag}" does not match template id "${templateId}"`,
      );
    }

    if (!customElements.get(tag)) customElements.define(tag, target);
    return tag;
  }

  static #install(ctor: ElementConstructor): void {
    if (installedClasses.has(ctor)) return;
    installedClasses.add(ctor);

    const statics = ctor as ElementStatics;
    const proto = ctor.prototype;

    for (const [name, declaration] of Object.entries(statics.attrs ?? {})) {
      reserve(name, statics);

      // Keep the descriptors inside the class body so the getters can reach
      // the private value maps without widening the public surface.
      const get = function (this: BaseElement): unknown {
        return this.#readAttribute(name, declaration);
      };
      const set = function (this: BaseElement, value: unknown): void {
        this.#writeAttribute(name, declaration, value);
      };

      (get as unknown as Record<symbol, unknown>)[INSTALLED] = true;
      defineAccessor(proto, name, get, set);
    }

    for (const [name, declaration] of Object.entries(statics.props ?? {})) {
      reserve(name, statics);

      const get = function (this: BaseElement): unknown {
        return this.#readProperty(name, declaration);
      };
      const set = function (this: BaseElement, value: unknown): void {
        this.#writeProperty(name, declaration, value);
      };

      (get as unknown as Record<symbol, unknown>)[INSTALLED] = true;
      defineAccessor(proto, name, get, set);
    }
  }

  #data?: TData;
  #refs?: TRefs;
  #attrValues = new Map<string, unknown>();
  #propValues = new Map<string, unknown>();
  #attachments: Attachment[] = [];
  #authored: Node[] | null = null;
  #listeners: Array<{ target: EventTarget; type: string; handler: EventListener }> = [];
  #built = false;
  #attached = false;
  #generation = 0;
  #queued = false;
  #changed = new Set<string>();
  #updatePromise: Promise<void> = Promise.resolve();
  #settle?: () => void;
  #runningWillUpdate = false;

  constructor() {
    super();
    BaseElement.#install(this.constructor as unknown as ElementConstructor);
  }

  /** Current mount generation; bumps on every connect and disconnect. */
  get generation(): number {
    return this.#generation;
  }

  /** Resolves when the pending (or most recent) update finishes. */
  get updateComplete(): Promise<void> {
    return this.#updatePromise;
  }

  /** Generated `*Refs` for this element's stamped template. */
  get refs(): TRefs {
    if (!this.#refs) this.#resolveRefs();
    return this.#refs as TRefs;
  }

  /** Built-in reactive row data; a list assigns this per item. */
  get data(): TData | undefined {
    return this.#data;
  }

  set data(value: TData | undefined) {
    if (Object.is(this.#data, value)) return;
    this.#data = value;
    this.#enqueue("data");
  }

  connectedCallback(): void {
    this.#generation += 1;
    this.#attached = true;

    if (!this.#built) {
      this.#built = true;
      this.#authored = Array.from(this.childNodes);
      this.#stamp();
      this.#resolveRefs();
      this.#wireListeners();
      this.build();
      this.#authored = null;
    } else {
      this.#wireListeners();
      for (const attachment of this.#attachments) attachment.attach();
    }

    this.#enqueue("*");
  }

  disconnectedCallback(): void {
    this.#generation += 1;
    this.#attached = false;

    this.#unwireListeners();

    for (let index = this.#attachments.length - 1; index >= 0; index -= 1) {
      this.#attachments[index].detach();
    }

    this.#queued = false;
    this.#changed.clear();

    const settle = this.#settle;
    this.#settle = undefined;
    settle?.();
  }

  /** Runs once, after the template is stamped and refs are cached. */
  build(): void {}

  /** Derive or clamp state synchronously before an update is queued. */
  willUpdate(_changed: ChangeSet): void {}

  /** Patch the mounted DOM. The default patches `data`. */
  update(_changed: ChangeSet): void {
    if (this.#data !== undefined) this.patch(this.#data);
  }

  /** Runs after this update's DOM writes. */
  updated(_changed: ChangeSet): void {}

  /** Delegate a full data object to `static template.patch()`. */
  patch(data: TData): void {
    const template = (this.constructor as ElementStatics).template;
    if (!template) {
      throw new Error(
        `<${this.tagName.toLowerCase()}> has no static template; build its DOM in build()`,
      );
    }
    template.patch(this, data);
  }

  /** Read one ref through its element class, with a runtime check. */
  refAs<T extends Element>(
    ctor: abstract new (...args: any[]) => T,
    name: keyof TRefs & string,
  ): T {
    const element = (this.refs as Record<string, unknown>)[name];
    if (!(element instanceof ctor)) {
      const actual = element?.constructor?.name ?? "nothing";
      throw new Error(
        `<${this.tagName.toLowerCase()}> ref "${String(name)}" is ${actual}, not ${ctor.name}`,
      );
    }
    return element;
  }

  /**
   * Register a reusable behavior. Its inner effects are torn down with it, LIFO
   * with every other attachment on this element.
   */
  use<T extends BaseController<any>>(controller: T): T {
    const attachment: Attachment = {
      attach: () => controller.attach(this),
      detach: () => controller.detach(),
    };

    this.#attachments.push(attachment);
    if (this.#attached) attachment.attach();
    return controller;
  }

  /** Register a leaf effect. */
  effect(effect: EffectLike<BaseElement<TData, TRefs>>): BaseEffect<BaseElement<TData, TRefs>> {
    const leaf = toEffect(effect);
    const attachment: Attachment = {
      attach: () => leaf.attach(this),
      detach: () => leaf.detach(),
    };

    this.#attachments.push(attachment);
    if (this.#attached) attachment.attach();
    return leaf;
  }

  /**
   * Guard an async continuation against a stale mount.
   *
   * ```ts
   * query.ensure().then(this.guard((value) => { this.patch(value); }));
   * ```
   */
  protected guard<TArgs extends unknown[]>(
    handler: (...args: TArgs) => void,
  ): (...args: TArgs) => void {
    const generation = this.#generation;
    return (...args) => {
      if (generation === this.#generation) handler(...args);
    };
  }

  /**
   * Dispatch a declared UI event.
   *
   * An event absent from `static emits` throws (diagnostic 1009) instead of
   * silently escaping the component's contract.
   */
  emit<TEvent extends BaseEvent<any>>(event: TEvent): TEvent {
    const emits = (this.constructor as ElementStatics).emits ?? [];
    if (!emits.includes(event.constructor as EventConstructor)) {
      const name = event.constructor.name || "anonymous event";
      throw new Error(
        `[1009] <${this.tagName.toLowerCase()}> emitted ${name} without declaring it in static emits`,
      );
    }

    this.dispatchEvent(event);
    return event;
  }

  /** Add a manual update request, usually unnecessary. */
  requestUpdate(changed: string | Iterable<string> = []): void {
    if (typeof changed === "string") this.#changed.add(changed);
    else for (const name of changed) this.#changed.add(name);

    if (this.#attached) this.#schedule();
  }

  /** Run a queued update synchronously, e.g. before measuring the DOM. */
  flush(): void {
    if (this.#queued) this.#performUpdate();
  }

  /** Authored Light-DOM nodes captured before the template stamp. */
  protected takeAuthored(): Node[] {
    const nodes = this.#authored ?? [];
    this.#authored = null;
    return nodes;
  }

  #stamp(): void {
    const template = (this.constructor as ElementStatics).template;
    if (!template) return;

    this.replaceChildren(template.clone());
    customElements.upgrade?.(this);
  }

  #resolveRefs(): void {
    const refs: Record<string, Element> = {};

    for (const node of this.querySelectorAll("[data-ref]")) {
      const name = node.getAttribute("data-ref")?.trim();
      // First match wins. This keeps a host ref (for example the page's
      // `<mocho-tabs data-ref="tabs">`) from being shadowed by a node with the
      // same ref name inside the nested component's own template.
      if (name && refs[name] === undefined) refs[name] = node;
    }

    this.#refs = refs as TRefs;
  }

  #unwireListeners(): void {
    for (const { target, type, handler } of this.#listeners) {
      target.removeEventListener(type, handler);
    }
    this.#listeners = [];
  }

  #wireListeners(): void {
    this.#unwireListeners();

    const statics = this.constructor as ElementStatics;
    const refs = this.refs as Record<string, Element>;

    for (const [refName, eventName, methodName] of conventionHandlers(this, refs)) {
      const node = refs[refName];
      if (!node) {
        throw new Error(
          `<${this.tagName.toLowerCase()}> has ${methodName}() but no data-ref="${refName}"`,
        );
      }

      const method = (this as unknown as Record<string, unknown>)[methodName];
      if (typeof method !== "function") continue;

      const listener = (method as (event: Event) => void).bind(this);
      node.addEventListener(eventName, listener);
      this.#listeners.push({ target: node, type: eventName, handler: listener });
    }

    for (const [key, value] of Object.entries(statics.on ?? {})) {
      const method = typeof value === "function" ? value : this.#method(value);
      if (typeof method !== "function") {
        const name = typeof value === "function" ? value.name : value;
        throw new Error(`<${this.tagName.toLowerCase()}> static on refers to missing "${name}"`);
      }

      const { type, key: filter } = parseOnKey(key);
      const handler = (event: Event) => {
        if (filter !== undefined && (event as KeyboardEvent).key !== filter) return;
        method.call(this, event);
      };

      this.addEventListener(type, handler);
      this.#listeners.push({ target: this, type, handler });
    }
  }

  #method(name: string): ((event: Event) => void) | undefined {
    const method = (this as unknown as Record<string, unknown>)[name];
    return typeof method === "function" ? (method as (event: Event) => void) : undefined;
  }

  #enqueue(name: string): void {
    this.#changed.add(name);
    if (!this.#attached) return;

    if (!this.#runningWillUpdate) {
      this.#runningWillUpdate = true;
      try {
        this.willUpdate(new Set(this.#changed));
      } finally {
        this.#runningWillUpdate = false;
      }
    }

    this.#schedule();
  }

  #schedule(): void {
    if (this.#queued) return;
    this.#queued = true;
    this.#updatePromise = new Promise<void>((resolve) => {
      this.#settle = resolve;
    });

    const run = () => {
      if (this.#queued) this.#performUpdate();
    };

    if (typeof globalThis.queueMicrotask === "function") globalThis.queueMicrotask(run);
    else void Promise.resolve().then(run);
  }

  #performUpdate(): void {
    if (!this.#attached) {
      this.#queued = false;
      return;
    }

    this.#queued = false;
    const settle = this.#settle;
    this.#settle = undefined;
    const changed = this.#changed;
    this.#changed = new Set<string>();

    try {
      this.update(changed);
      this.updated(changed);
    } finally {
      settle?.();
    }
  }

  #readAttribute(name: string, declaration: AttributeOptions): unknown {
    if (this.#attrValues.has(name)) return this.#attrValues.get(name);

    const attribute = attributeName(name, declaration);
    const raw = this.getAttribute(attribute);
    const value = raw === null ? defaultAttribute(declaration) : parseAttribute(raw, declaration);
    this.#attrValues.set(name, value);
    return value;
  }

  #writeAttribute(name: string, declaration: AttributeOptions, value: unknown): void {
    const next = coerceAttribute(value, declaration);
    const previous = this.#readAttribute(name, declaration);
    if (Object.is(previous, next)) return;

    this.#attrValues.set(name, next);
    if (declaration.reflect) reflectAttribute(this, name, declaration, next);
    this.#enqueue(name);
  }

  #readProperty(name: string, declaration: PropertyOptions): unknown {
    if (this.#propValues.has(name)) return this.#propValues.get(name);

    const value = propertyDefault(declaration);
    this.#propValues.set(name, value);
    return value;
  }

  #writeProperty(name: string, declaration: PropertyOptions, value: unknown): void {
    const previous = this.#readProperty(name, declaration);
    if (Object.is(previous, value)) return;

    this.#propValues.set(name, value);
    this.#enqueue(name);
  }

  attributeChangedCallback(
    attribute: string,
    _oldValue: string | null,
    value: string | null,
  ): void {
    const attrs = (this.constructor as ElementStatics).attrs;
    if (!attrs) return;

    for (const [name, declaration] of Object.entries(attrs)) {
      if (attributeName(name, declaration) !== attribute) continue;

      const next =
        value === null ? defaultAttribute(declaration) : parseAttribute(value, declaration);
      const previous = this.#attrValues.get(name);
      this.#attrValues.set(name, next);
      if (!Object.is(previous, next)) this.#enqueue(name);
      return;
    }
  }
}

function reserve(name: string, statics: ElementStatics): void {
  if (name === "data" || name === "refs" || name === "build" || name === "update") {
    throw new Error(`${statics.tag ?? "element"}: "${name}" is a reserved Kerpa member`);
  }
  if (statics.attrs?.[name] && statics.props?.[name]) {
    throw new Error(`${statics.tag ?? "element"}: "${name}" is declared in both attrs and props`);
  }
}

function defineAccessor(
  proto: object,
  name: string,
  get: (this: BaseElement) => unknown,
  set: (this: BaseElement, value: unknown) => void,
): void {
  const existing = Object.getOwnPropertyDescriptor(proto, name);
  if (existing && !(existing.get as Record<symbol, unknown> | undefined)?.[INSTALLED]) return;

  Object.defineProperty(proto, name, {
    configurable: true,
    enumerable: true,
    get,
    set,
  });
}

function attributeName(name: string, declaration: AttributeOptions): string {
  return declaration.attr ?? name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function defaultAttribute(declaration: AttributeOptions): unknown {
  if (declaration.default !== undefined) return declaration.default;
  if (declaration.type === Boolean) return false;
  if (declaration.type === Number) return 0;
  if (declaration.type === String || declaration.type === undefined) return "";
  return undefined;
}

function parseAttribute(raw: string, declaration: AttributeOptions): unknown {
  if (declaration.type === Boolean) return true;
  if (declaration.type === Number) {
    const value = Number(raw);
    return Number.isNaN(value) ? 0 : value;
  }
  if (declaration.type === String || declaration.type === undefined) return raw;
  if (typeof declaration.type === "function") return declaration.type(raw);
  return raw;
}

function coerceAttribute(value: unknown, declaration: AttributeOptions): unknown {
  if (value === null || value === undefined) {
    return declaration.type === Boolean ? false : defaultAttribute(declaration);
  }
  if (declaration.type === Boolean) return Boolean(value);
  if (declaration.type === Number) {
    const number = Number(value);
    return Number.isNaN(number) ? 0 : number;
  }
  if (declaration.type === String || declaration.type === undefined) return stringValue(value);
  if (typeof declaration.type === "function") return declaration.type(stringValue(value));
  return value;
}

function reflectAttribute(
  element: BaseElement<any, any>,
  name: string,
  declaration: AttributeOptions,
  value: unknown,
): void {
  const attribute = attributeName(name, declaration);

  if (value === null || value === undefined || (declaration.type === Boolean && value === false)) {
    element.removeAttribute(attribute);
  } else {
    element.setAttribute(attribute, stringValue(value));
  }
}

/** Attribute text for a property value; objects are serialized, not coerced. */
function stringValue(value: unknown): string {
  if (typeof value === "object" && value !== null) return JSON.stringify(value);
  return String(value);
}

function propertyDefault(declaration: PropertyOptions): unknown {
  const value = declaration.default;
  return typeof value === "function" ? (value as () => unknown)() : value;
}

/** `shift-text` -> `ShiftText`; `inc` -> `Inc`. */
function pascalCase(name: string): string {
  return name
    .split(/[-_:]+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join("");
}

/** Collect `on<Ref><Event>` methods and resolve them against cached refs. */
function* conventionHandlers(
  element: BaseElement<any, any>,
  refs: Record<string, Element>,
): Generator<[string, string, string]> {
  const names = new Set<string>();

  for (
    let proto = Object.getPrototypeOf(element);
    proto && proto !== BaseElement.prototype;
    proto = Object.getPrototypeOf(proto)
  ) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name.startsWith("on") && name.length > 2) names.add(name);
    }
  }

  const refNames = Object.keys(refs).sort((a, b) => b.length - a.length);

  for (const name of names) {
    for (const refName of refNames) {
      const prefix = `on${pascalCase(refName)}`;
      if (!name.startsWith(prefix) || name.length === prefix.length) continue;

      const event = name.slice(prefix.length);
      if (event[0] !== event[0]!.toUpperCase()) continue;

      yield [refName, event.toLowerCase(), name];
      break;
    }
  }
}

/** Split `keydown:Escape` into a DOM event and key filter. */
function parseOnKey(key: string): { type: string; key?: string } {
  const index = key.indexOf(":");
  if (index === -1) return { type: key };

  const type = key.slice(0, index);
  const filter = key.slice(index + 1);

  if (type === "keydown" || type === "keyup" || type === "keypress") {
    return { type, key: filter };
  }

  // Event names such as `kerpa:line-remove` contain a colon too.
  return { type: key };
}
