# Kerpa Framework — Developer Documentation

## 1. Philosophy & Architecture

The **Kerpa Framework** is a convention-driven, Light-DOM Web Component architecture built on standard browser primitives (`<template>`, Custom Elements, `replaceChildren`), TypeScript content mappers, and strict architectural boundaries.

Kerpa preserves the simplicity and speed of direct Light-DOM manipulation—keeping Tailwind CSS utilities, design tokens, focus, scroll position, and text selection intact—while replacing string-based template lookups and global store coupling with strongly typed classes.

Kerpa is governed by a single directional law:

> **"Events go up, data comes down, actions react, and effects keep things attached."**

- **Events Go Up:** Child elements emit explicit, class-based typed events (`UiEvent<T>`) to announce interactions or state changes.
- **Data Comes Down:** Parent layers pass primitives via HTML attributes and structured data or capability-scoped store handles down via JavaScript properties.
- **Actions React:** Stateless, atomic handlers respond to incoming UI events to process intent within strict layer permissions.
- **Effects Keep Things Attached:** Lifecycle-aware processes (subscriptions, focus traps, timers, outside-click listeners) attach on mount and tear down deterministically on disconnect.

### Anti-Magic Principles

1. **Static Shell, In-Place Patching:** `build()` stamps the Light-DOM shell once from a typed `BaseTemplate<TData>` class. `update()` patches only the slots and refs in place—never re-serializing `innerHTML`, so focus, scroll position, and selections are never destroyed.
2. **No Global Store Singletons in Components:** Earlier patterns read from a global `store` inside every element. In Kerpa, components receive typed data or capability-scoped handles (`Reader`, `Transport`) from above, making every element portable, predictable, and testable in isolation.
3. **Standards Over Syntax Tricks:** Kerpa avoids experimental decorators (`@attr`, `@prop`, `@list`) that create friction with TypeScript compiler configurations. State, attributes, templates, and events are declared using clean static fields and standard TypeScript classes.
4. **One File, One ID, One Tag:** `kerpa-counter.template.html` defines `<template id="kerpa-counter">`, generates `KerpaCounterData` & `KerpaCounterRefs`, pairs with `KerpaCounterTemplate`, and backs `<kerpa-counter>`.
5. **Fail Loudly at Build Time & Startup:** Mismatched template IDs, invalid slots, missing `data-ref` targets, or undeclared event emissions fail fast at build time or startup.

---

## 2. Evolution: From String Lookups to Typed Template Classes

Understanding how Kerpa evolves the classic `KerpaElement` pattern clarifies every convention in the framework:

### What Worked (Preserved)

- **Light DOM Everywhere:** Components render directly into their own Light DOM so Tailwind classes and CSS custom properties work without Shadow DOM boundary friction.
- **`build()` Once, `update()` Often:** Separating initial DOM stamping (`build()`) from surgical DOM patching (`update()`) keeps updates fast and preserves browser state.
- **Cached `data-ref` Lookups:** Querying and caching `data-ref` nodes once avoids repeated DOM traversals.

### What Improved (Upgraded via Content Mappers)

| Legacy `KerpaElement`                         | Modern Kerpa Framework                         | Why It Matters                                                                             |
| :-------------------------------------------- | :--------------------------------------------- | :----------------------------------------------------------------------------------------- |
| `this.useTemplate("tpl-counter")` (string ID) | `static template = KerpaCounterTemplate`       | Eliminates magic strings; missing templates fail at compile/import time.                   |
| `this.ref("label").textContent = ...`         | `this.template.patch(this, data)`              | `BaseTemplate<TData>` owns both initial `render()` and surgical `patch()` against `TData`. |
| `this.ref("inc").addEventListener(...)`       | `onIncClick()` convention                      | Auto-wired on `build()` and deterministically cleaned up on `disconnectedCallback`.        |
| `store.addEventListener("change", ...)`       | Microtask-batched `attrs`, `props`, & `Reader` | Prevents every leaf node from re-rendering on unrelated global store changes.              |
| `customElements.define("...", Cls)`           | `KerpaElement.define(Cls)` / auto-registry     | Uses `static tag` (derived from template ID) as the single source of truth.                |

---

## 3. Layered Component Architecture

Kerpa encodes architectural boundaries directly into its class hierarchy. Every layer inherits the Light-DOM `build()` / `update()` foundation while enforcing strict rules on what data it can read and what mutations it can trigger.

| Layer        | Base Class          | Example                      | Primary Role                                          | Read / Write Permissions                                              |
| :----------- | :------------------ | :--------------------------- | :---------------------------------------------------- | :-------------------------------------------------------------------- |
| **Template** | `BaseTemplate<T>`   | `KerpaCounterTemplate`       | Pure DOM cloning, initial render & surgical `patch()` | Reads `TData`; mutates Light-DOM slots/bindings only                  |
| **Element**  | `BaseElement<T>`    | `KerpaCounter`, `KerpaBadge` | Atomic UI primitive (Button, Input, Counter)          | Reads own `attrs` & `props`; patches own DOM & local focus            |
| **Section**  | `BaseSection<T>`    | `KerpaHeader`, `MochoCart`   | Composite UI block (Header, Card, Cart)               | Reads own `props` & `Reader<T>`; writes child props                   |
| **Layout**   | `BaseLayout<T>`     | `KerpaSidebar`, `MochoApp`   | Structural frame (Shell, Grid, Sidebar)               | Reads own `props` & slot allocations; manages Light-DOM slots         |
| **Page**     | `BasePage<T>`       | `MochoSellPage`              | Route view controller                                 | Reads `Query` state & Router params; holds `Transport` for `Commands` |
| **App**      | `BaseApp`           | `MochoApp`                   | Root application context (`<mocho-app>`)              | Reads global config/theme; owns Theme registry & singleton services   |
| **Router**   | `BaseRouter`        | `KerpaRouter`                | URL synchronization engine                            | Reads `window.location`; writes route parameters & history state      |
| **Data**     | `Query` / `Command` | `IncrementCounterCommand`    | Network & cache layer                                 | Reads/writes normalized store cache; executes API calls               |

### How the Pattern Permeates Every Layer

Because every UI layer builds on `BaseElement`, the exact same mental model scales from a 10-line counter to an entire POS application:

- **At the `BaseElement` layer:** `static template` stamps an atomic control (`<kerpa-counter>`). `onIncClick()` emits `CounterIncrement` upward; `update()` calls `this.patch(this.data)`.
- **At the `BaseSection` layer:** `static template` stamps a composite card or cart (`<mocho-cart>`). It passes `Reader` data down to child elements via properties and reconciles keyed lists (`data-each`) in place.
- **At the `BaseLayout` layer:** `static template` stamps structural chrome (`<mocho-sidebar>`) and adopts Light-DOM children into named regions without owning business state.
- **At the `BasePage` layer:** `static template` stamps the page skeleton (`<mocho-sell>`), wires `Reader` handles into child sections in `build()`, and handles bubbled `UiEvent`s by executing `this.do(CommandClass, payload)`.
- **At the `BaseApp` layer:** `<mocho-app>` sits as a single concrete tag in `index.html`, initializing the theme, router, and store context for the tree below.

---

## 4. Content Mappers & `BaseTemplate<T>`

Kerpa uses `@kerpa/content-mapper` at build time so there is **zero runtime template parsing** in the browser.

### 4.1 HTML as the Data Contract

Markup inside `.template.html` files uses `data-slot` to generate the TypeScript data contract, `data-bind` for declarative DOM updates, and `data-ref` for typed element references.

```html
<!-- kerpa-counter.template.html -->
<template id="kerpa-counter">
  <div class="flex items-center gap-2 p-4">
    <span data-ref="label" data-slot="label" data-bind="label" class="text-sm text-gray-600"></span>
    <button data-ref="inc" type="button" class="rounded bg-blue-600 px-3 py-1 text-white">
      +1
    </button>
  </div>
</template>
```

At build time, `@kerpa/content-mapper` emits the typed template export along with `KerpaCounterData` and `KerpaCounterRefs`:

```ts
// Generated automatically from kerpa-counter.template.html
export interface KerpaCounterData {
  label: string;
}

export interface KerpaCounterRefs {
  label: HTMLSpanElement;
  inc: HTMLButtonElement;
}
```

#### Directive Reference

| Directive                 | Purpose                                                                                           | Typed in `*Data`?       | Examples                                        |
| :------------------------ | :------------------------------------------------------------------------------------------------ | :---------------------- | :---------------------------------------------- |
| `data-slot`               | Declares the data contract (`string`, `:number`, `:boolean`)                                      | **Yes**                 | `data-slot="qty:number"`                        |
| `data-bind`               | Declares DOM update behavior (`text`, `:show`, `:attr:`, `:prop:`, `:class:`, `:style:`, `:html`) | No                      | `data-bind="soldOut:class:opacity-50"`          |
| `data-each` / `data-item` | Declares a keyed collection rendered via a child custom element                                   | **Yes (`ChildData[]`)** | `data-each="items" data-item="mocho-cart-line"` |
| `data-ref`                | Marks an internal node for typed lookup via `this.refs` & `on<Ref><Event>`                        | **Yes (`*Refs`)**       | `data-ref="inc"`                                |

### 4.2 `BaseTemplate<TData>`: Render Once, Patch in Place

`BaseTemplate<TData>` is the bridge between static `<template>` markup and live Light-DOM elements. It supports two operations:

1. **`render(data)`:** Clones the `<template>` into a fresh `DocumentFragment` and populates initial values (ideal for SSR, dialogs, or standalone fragments).
2. **`patch(root, data)`:** Mutates an already-mounted Light-DOM container in place—updating only the bound slots/directives without touching `innerHTML` or disturbing focus.

```ts
// base-template.ts
export abstract class BaseTemplate<TData> {
  constructor(protected readonly template: HTMLTemplateElement) {}

  get id(): string {
    return this.template.id;
  }

  /** Clones the template's read-only DocumentFragment per MDN HTMLTemplateElement spec */
  clone(): DocumentFragment {
    return this.template.content.cloneNode(true) as DocumentFragment;
  }

  /** Creates a populated DocumentFragment for initial mount */
  render(data: TData): DocumentFragment {
    const fragment = this.clone();
    this.patch(fragment, data);
    return fragment;
  }

  /** Surgically updates an existing Light-DOM subtree without destroying focus or scroll */
  abstract patch(root: ParentNode, data: TData): void;
}
```

Because `BaseTemplate` automatically applies standard `data-slot` / `data-bind` mappings by default, subclasses only override `patch()` when custom formatting or complex DOM adjustments are needed:

```ts
// kerpa-counter.template.ts
import { BaseTemplate } from "@kerpa/core";
import counterTpl, { type KerpaCounterData } from "./kerpa-counter.template.html";

export class KerpaCounterTemplate extends BaseTemplate<KerpaCounterData> {
  constructor(tpl: HTMLTemplateElement = counterTpl) {
    super(tpl);
  }

  patch(root: ParentNode, data: KerpaCounterData): void {
    root.querySelector('[data-slot="label"]')!.textContent = data.label;
  }
}
```

---

## 5. Building Custom Elements (`BaseElement` Lifecycle)

When a `BaseElement` subclass declares `static template`, the base class automates template stamping, `customElements.upgrade()`, ref caching, and convention-based event binding during `build()`.

### 5.1 The Complete Counter Example

```ts
// kerpa-counter.element.ts
import { BaseElement, UiEvent } from "@kerpa/core";
import { KerpaCounterTemplate } from "./kerpa-counter.template";
import type { KerpaCounterData, KerpaCounterRefs } from "./kerpa-counter.template.html";

export class CounterIncrement extends UiEvent<{ step: number }> {
  static readonly eventName = "kerpa:counter-increment";
}

export class KerpaCounter extends BaseElement<KerpaCounterData, KerpaCounterRefs> {
  static tag = "kerpa-counter";
  static template = new KerpaCounterTemplate();
  static emits = [CounterIncrement] as const;

  static attrs = {
    count: { type: Number, reflect: true },
    step: { type: Number },
  } as const;

  // 1. Runs once on first connect after `static template` is stamped into Light DOM
  build(): void {
    // `this.refs.inc` and `this.refs.label` are already typed and cached
    this.refs.inc.setAttribute("aria-label", "Increment counter");
  }

  // 2. Auto-wired by convention to `data-ref="inc"` click events (and auto-cleaned on disconnect)
  onIncClick(): void {
    const step = this.step || 1;
    this.count = (this.count || 0) + step;
    this.emit(new CounterIncrement({ step }));
  }

  // 3. Runs on initial mount and whenever `count` or `step` changes (microtask-batched)
  update(): void {
    this.patch({
      label: `Count: ${this.count ?? 0}`,
    });
  }
}

BaseElement.define(KerpaCounter);
```

Usage in HTML:

```html
<kerpa-counter count="0" step="1"></kerpa-counter>
```

### 5.2 What `BaseElement` Handles Automatically

1. **Template Stamping in `connectedCallback`:** On first connection, if `static template` is defined, `BaseElement` calls `this.replaceChildren(template.clone())`, upgrades nested custom elements (`customElements.upgrade(this)`), and resolves `this.refs`.
2. **Convention Event Wiring (`on<Ref><Event>`):** Methods matching `on<Ref><Event>` (e.g., `onIncClick`, `onQueryInput`) are automatically bound to the corresponding `data-ref` node during `build()` and removed via an internal `AbortController` on `disconnectedCallback`.
3. **Surgical Patching (`this.patch(data)`):** Delegates directly to `static template.patch(this, data)` inside `update()`.
4. **Element Registration (`BaseElement.define(Cls)`):** Idempotently registers `Cls.tag` with `customElements.define`, preventing duplicate registration errors during hot module reload (HMR).

---

## 6. State, Reactivity & Keyed List Reconciliation

Kerpa avoids decorator magic in favor of explicit `static attrs` and `static props` definitions backed by standard prototype getters/setters and a centralized microtask scheduler.

### 6.1 Declaring Attributes & Properties

- **`static attrs`:** Maps HTML attributes to typed properties. Supports automatic parsing (`String`, `Number`, `Boolean`), attribute reflection (`reflect: true`), and validation.
- **`static props`:** Declares internal JavaScript state (objects, arrays, `Reader` handles) that triggers `update()` without serializing to the DOM attribute tree.

```ts
export class ProductCard extends BaseSection<ProductCardData, ProductCardRefs> {
  static tag = "product-card";
  static template = new ProductCardTemplate();

  static attrs = {
    productId: { type: String, attr: "product-id", reflect: true },
    soldOut: { type: Boolean, attr: "sold-out" },
  } as const;

  static props = {
    qty: { default: 0 },
  } as const;
}
```

### 6.2 Reactivity Lifecycle

1. **Mutation:** An `attrs`-backed attribute changes or a `props`-backed property is assigned (`this.qty = 2`).
2. **`willUpdate(changed)`:** Fires synchronously before queuing; ideal for deriving state or clamping values.
3. **Microtask Batching:** Multiple synchronous mutations collapse into a single `update()` pass on the microtask queue. Call `this.flush()` only when synchronous DOM measurement is required.
4. **`update(changed)`:** Executes `this.patch(...)`, updates `data-bind` targets, and runs keyed list reconciliation.
5. **`updated(changed)`:** Fires immediately after DOM mutations complete.
6. **`this.updateComplete`:** A `Promise<void>` that resolves once the render cycle settles.

### 6.3 Light-DOM Adoption (`adopt`)

When a layout or composite element wraps authored child markup in HTML (such as `<mocho-dialog>`), `this.adopt()` projects existing Light-DOM children into matching slot containers (`data-slot-target="header"` or `<slot>`) during `build()` before stamping the template shell, keeping everything in Light DOM.

### 6.4 Keyed List Reconciliation (Zero Instance Teardown)

Rather than using template-level `@list` macros that destroy and recreate DOM nodes on array updates, Kerpa reconciles collections (`data-each`) by **stable key** (`data-key="id"`):

1. **Instance Reuse:** When an array updates, existing custom element instances (`<cart-line>`) matching a key are **kept alive in place** or reordered via `Node.prototype.moveBefore` / `insertBefore`.
2. **State & Effect Preservation:** Because existing elements are not removed and re-inserted, their `connectedCallback` and `disconnectedCallback` do not re-fire—preserving active Effects, focus state, CSS transitions, and local `props`.
3. **Targeted Property Patching:** Only the item's updated data properties are assigned (`el.data = nextItem`), triggering microtask `update()` cycles solely on rows whose data actually changed.

---

## 7. Events, Actions & Effects

### 7.1 Class-Based Typed Events (`UiEvent<T>`)

Kerpa replaces untyped string `CustomEvent`s with strictly typed event classes inheriting from `UiEvent<TPayload>`.

- **Naming Convention:** `<Source><Verb>` (e.g., `ButtonSelect`, `MenuToggle`, `LineRemove`, `OrderCancel`).
- **Startup `emits` Validation:** Every component declares its outbound events in `static emits = [...]`. In development, dispatching an undeclared event throws immediately.

```ts
export class LineRemove extends UiEvent<{ id: string }> {
  static readonly eventName = "kerpa:line-remove";
}

export class CartLine extends BaseSection<CartLineData, CartLineRefs> {
  static tag = "cart-line";
  static template = new CartLineTemplate();
  static emits = [LineRemove] as const;

  onRemoveBtnClick(): void {
    this.emit(new LineRemove({ id: this.data.id }));
  }
}
```

### 7.2 Actions & Conventions

Actions are stateless, one-shot handlers that react to UI events. Instead of decorators, Kerpa uses predictable naming conventions and a declarative `static on` map:

- **Ref Convention (`on<Ref><Event>`):** Automatically binds DOM events on `data-ref` elements (e.g., `data-ref="removeBtn"` + `click` $\rightarrow$ `onRemoveBtnClick(e)`).
- **Declarative Event Map (`static on`):** Maps bubbled `UiEvent` classes or keyboard/backdrop shortcuts to handler methods.

```ts
export class MochoCart extends BaseSection<MochoCartData, MochoCartRefs> {
  static tag = "mocho-cart";
  static template = new MochoCartTemplate();

  static on = {
    [LineRemove.eventName]: "handleLineRemove",
    "keydown:Escape": "handleClose",
  } as const;

  handleLineRemove(event: LineRemove): void {
    // ActionContext enforces that a Section cannot mutate Page-level stores directly
    this.emit(new CartLineRemoveIntent(event.detail));
  }
}
```

### 7.3 Deterministic Effect Cleanup Ordering

Effects represent continuous, lifecycle-bound operations (store subscriptions, timers, `ResizeObserver`s, outside-pointer listeners). Kerpa guarantees **deterministic LIFO (Last-In, First-Out) teardown** so dependent resources never outlive their owners or leak across rapid route changes.

#### Lifecycle & Teardown Rules

1. **Attach on Connect:** Effects registered via `this.effect(...)` or reusable controllers via `this.use(...)` activate only after the element connects to the DOM (`connectedCallback`).
2. **Reverse-Order Disposal (LIFO):** When `disconnectedCallback` runs, effects tear down in the **exact reverse order** of registration (inner subscriptions and DOM listeners detach before outer store handles or observers close).
3. **Async Generation Guard (`isConnected`):** Every async callback (such as `Query` resolution or `Command` completion) checks an internal mount generation token. If a component disconnects while a network request is in flight, stale callbacks are dropped before touching `this.refs` or `this.props`.
4. **Re-mount Idempotency:** If an element is moved across containers, any existing effect disposers run cleanly before re-attaching on reconnect.

```ts
export class DropdownMenu extends BaseSection<DropdownMenuData, DropdownMenuRefs> {
  static tag = "dropdown-menu";
  static template = new DropdownMenuTemplate();

  build(): void {
    // 1. Attached first -> torn down last
    this.use(new FocusTrapController(this.refs.panel));

    // 2. Attached second -> torn down first
    this.effect(
      CloseOnOutsidePointerDown(this, () => {
        this.open = false;
      }),
    );
  }
}
```

---

## 8. State Management & Capability-Based Store Handles

### 8.1 Three State Domains

1. **Remote State (`Store`):** Normalized, network-derived caches managed via `Query<T>` and `Command<TPayload, TResult>`.
2. **Local Persistent State (`Setting<T>`):** Schema-validated preferences backed by `localStorage` or `IndexedDB` (e.g., active terminal ID, dark mode).
3. **URL State (`Router`):** Deep-linkable route parameters and query strings synchronized with the History API.

### 8.2 Queries, Selectors & Commands

- **`Query<T>`:** Read-only async data stream with automatic deduplication, `staleTime`, and focus/interval refetch effects.
- **`Selector<TIn, TOut>`:** Pure, memoized projection computed from one or more Queries.
- **`Command<TPayload, TResult>`:** Encapsulates mutations with optimistic cache updates, concurrency policies (`queue`, `replace`, `drop`), and automatic query invalidation. Invoked in Pages via `this.do(SubmitOrderCommand, payload)` with `onSubmitOrderSuccess` / `onSubmitOrderError` hooks.

### 8.3 Capability-Based Store Handles

Rather than allowing every element to import a global `store` singleton, Kerpa passes **capability-scoped handles** down the component tree, enforcing the Principle of Least Privilege:

| Handle Type        | Primary Responsibility       | Read Access               | Write Access           | Execute Commands  | Typical Layer        |
| :----------------- | :--------------------------- | :------------------------ | :--------------------- | :---------------- | :------------------- |
| **`Reader<T>`**    | Reactive UI consumption      | Yes (Queries & Selectors) | No                     | No                | `Section`, `Element` |
| **`Loader<T>`**    | Pre-fetching & cache warming | Status checks only        | Pre-load cache only    | No                | `Router`, `Layout`   |
| **`Writer<T>`**    | Synchronous cache updates    | Yes                       | Direct cache mutations | No                | `Command` internals  |
| **`Transport<C>`** | Network mutation invocation  | No                        | No                     | Yes (`this.do()`) | `Page`               |

When a `Reader<T>` handle is passed into a component's `props`, Kerpa automatically attaches a lifecycle-bound Effect that schedules `update()` whenever the subscribed `Query` or `Selector` emits new data—and detaches it cleanly on `disconnectedCallback`.

```ts
// Page owns Transport + Reader handles
export class SellPage extends BasePage<SellPageData, SellPageRefs> {
  static tag = "mocho-sell";
  static template = new MochoSellTemplate();

  build(): void {
    // Pass a read-only handle down to the Section; MochoCart cannot execute network commands
    this.refs.cart.cartReader = this.store.asReader(ActiveCartSelector);
  }

  onCheckoutRequested(event: CheckoutRequest): void {
    // Only the Page layer holds the Transport handle to invoke Commands
    this.do(CompleteSaleCommand, event.detail);
  }
}
```

---

## 9. Build Tooling & Diagnostics

Run the content mapper and template validator standalone or as part of your Vite build:

```bash
npx kerpa-template check src/app/lib/templates
```

| Diagnostic                        | Rule Enforced                                                                          |
| :-------------------------------- | :------------------------------------------------------------------------------------- |
| **`1004` Duplicate Slot**         | Prevents conflicting `data-slot` declarations within the same template.                |
| **`1005` Invalid Slot Type**      | Restricts slot annotations to `string`, `number`, and `boolean`.                       |
| **`1006` Duplicate Template ID**  | Ensures global uniqueness across all `*.template.html` files.                          |
| **`1007` Filename / ID Mismatch** | Enforces `<filename>.template.html` $\leftrightarrow$ `<template id="<filename>">`.    |
| **`1008` Circular List Import**   | Prevents cyclic `data-each` / `data-item` component dependencies.                      |
| **`1009` Undeclared Event**       | Fails fast in development if a component emits a `UiEvent` absent from `static emits`. |
