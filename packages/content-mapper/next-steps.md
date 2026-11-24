# Next steps: content mapper, `@kerpa/core`, and the Mocho template corpus

Status: implementation plan. The normative target is
[`kerpa_framework_developer_documentation.md`](../../kerpa_framework_developer_documentation.md)
(referred to below as **the developer doc**). This document turns that target
into an ordered plan for `@kerpa/content-mapper`, the base-class layer, and the
Mocho corpus in
[`mocho/services/pos-app/src/index.html`](../../../../../mocho/services/pos-app/src/index.html).
Where the developer doc and this plan disagree, the developer doc wins and this
file is the bug.

It does **not** propose copying Mocho's components. It uses Mocho as a stress
test for Kerpa's own conventions.

## Implementation status

Phase 0 (baseline and extraction), phase 1 (`@kerpa/core` runtime) and phase 2
(mapper contract) have landed:

- `Template` parses and validates every directive and generates both `*Data`
  and `*Refs`; `data-each` / `data-item` produce typed `ChildData[]` fields.
- `Pages.check()` is the single validation pass and implements `1004`–`1008`
  and `1010`–`1014`; `TemplateMapper` reports the per-file codes through the
  content-mapper protocol.
- The Vite plugin runs that pass on `configureServer` and `buildStart`, and
  `kerpa types` runs it before writing ambient declarations.
- `bin/extract-templates.js` plus `src/extract.js` split a single-file corpus
  into one template per file. The Mocho `index.html` fixture is in
  `test/fixtures/mocho.html` and exercises all 134 templates.
- [`@kerpa/core`](../core/README.md) provides `BaseTemplate`, `BaseElement`,
  `BaseComponent` → `BaseApp`, `BaseEvent` / `BaseUiEvent`, effects and
  controllers, keyed list reconciliation, capability handles, commands,
  transport, settings and the router. `BaseElement.define()` / `emit()` own
  diagnostic `1009`.
- The runtime is exercised by linkedom-backed tests and the executable counter
  walkthrough in `packages/core/test/fixtures/counter`, including generated
  `*Data` / `*Refs` type gates.

Phases 3–8 have landed in Mocho as one big-bang migration. The conversion
removed the transitional `MochoElement` entirely and moved every one of the 132
templates out of `index.html` into a `.template.html` file with a sibling
`.template.ts` module; `index.html` now holds only the document shell and four
root custom elements. The phases below record what each phase delivered.

One acceptance criterion remains open. Components and sections still read the
application store, subscribed through `liveUpdates()` in
`src/lib/ui/runtime.ts`, instead of taking injected `Reader` handles. Success
criterion 5 and the `Reader`/`Transport` half of phases 5–6 are therefore
future work; the class layering and template contracts are complete.

Companion documents:

- [`../core/README.md`](../core/README.md) — the runtime base classes.
- [`README.md`](./README.md) — what the content mapper does today.
- [Developer doc §4–§6](../../kerpa_framework_developer_documentation.md) —
  templates, elements and reactivity.
- [Developer doc §8–§9](../../kerpa_framework_developer_documentation.md) —
  capability handles, `Query`/`Command`, diagnostics.

## Current vs. target

The Mocho port is complete for classes and templates. The table records the
gap the migration closed; the state row is the one deliberate difference that
remains.

| Concern            | Before migration                                        | Landed                                                                     |
| ------------------ | ------------------------------------------------------- | -------------------------------------------------------------------------- |
| Template base      | `src/app/lib/templates/base.ts`, `BaseTemplate<TData>`  | `BaseTemplate<TData>` from `@kerpa/core`, with default `patch()`           |
| Element base       | `KerpaElement` reads the global `store`                 | `BaseElement<TData, TRefs>` with `attrs`/`props`, effects and typed events |
| Middle layers      | `BaseComponent` only                                    | `BaseComponent`, `BaseSection`, `BaseLayout`                               |
| Page base          | `src/app/lib/pages/base.ts`                             | `BasePage<TData, TRefs>` with `Reader` + `Transport` hooks                  |
| Generated contract | `*Data` **and** `*Refs`                                 | `*Data` **and** `*Refs`                                                    |
| `data-ref` typing  | Typed by tag, e.g. `inc: HTMLButtonElement`             | Typed by tag, e.g. `inc: HTMLButtonElement`                                |
| Diagnostics        | `1001`–`1014` in the mapper and `kerpa check`           | Developer doc `1004`–`1009` + mapper-local `1010`–`1014`                   |
| Filenames          | `UserCardTemplate.ts`                                   | `user-card.template.ts`                                                    |
| Binding            | Hand-written `querySelector` in classes                 | `BaseTemplate.patch()` applies `data-bind`                                 |
| State              | Global `store` import in elements                       | `store` subscribed through `liveUpdates()`; `Reader` handles still open     |
| Events             | Ad-hoc `CustomEvent`s                                   | `BaseEvent` / `BaseUiEvent<T>` + `static emits`                            |
| Lists              | Manual rendering                                        | `data-each` + `data-item` + `data-key` reconciliation                      |
| Validation         | `kerpa check` in the Vite plugin (`vp dev`, `vp build`) | `kerpa check` inside the Vite plugin, on `vp dev` and `vp build`; no bin   |

The transitional `MochoElement` and `src/lib/ui/element.ts` are deleted;
`index.html` no longer carries templates.

## Why Mocho is the test

`mocho/services/pos-app/src/index.html` is 1,906 lines with **134 templates** in
one document:

| Signal                    | Count |
| ------------------------- | ----: |
| `<template>` elements     |   134 |
| `data-bind` expressions   |   399 |
| `data-ref` lookups        |   161 |
| `data-each` loops         |    18 |
| `data-item` row templates |    18 |
| `data-key` declarations   |    14 |

The file already contains every layer Kerpa needs to support:

- **app / shell** — `mocho-app`
- **layout** — `mocho-appbar`, `mocho-sidebar`, `mocho-paneltabs`
- **pages** — `mocho-sell`, `mocho-sales`, `mocho-catalog`, `mocho-inventory`,
  `mocho-customers`, `mocho-staff`, `mocho-reports`, `mocho-settings`
- **sections** — `mocho-cart`, `mocho-checkout`, `mocho-panel`,
  `mocho-workflow`, `mocho-dialog`, `mocho-product-form`
- **elements** — `mocho-button`, `mocho-input`, `mocho-select`,
  `mocho-checkbox`, `mocho-combobox`, `mocho-table`, `mocho-tabs`, ...
- **rows / items** — `mocho-product-card`, `mocho-cart-line`,
  `mocho-cart-totals`, `mocho-nav-item`, `mocho-workflow-step`, ...
- **primitives** — `mocho-badge`, `mocho-stat`, `mocho-sep`, `mocho-empty`

It also shows the failure modes worth designing against:

- one file means duplicate ids, formatting drift and 134 things that cannot be
  diffed independently;
- `data-bind` mixes data selection with render instructions
  (`name`, `qty:show`, `id:attr:data-id`, `soldOut:class:text-muted-foreground`);
- some templates are one line, others are 100+ lines, with mixed indentation;
- there are malformed fragments (a stray `>` after several inline SVGs);
- list rows and their item templates are declared in two different places, with
  no enforced link between them.

The mapper owns extraction, typing and validation. The runtime owns application.
Mocho is the fixture that keeps both honest.

## Principles

1. **One file, one id, one tag.** `kerpa-counter.template.html` defines
   `<template id="kerpa-counter">`, generates `KerpaCounterData` and
   `KerpaCounterRefs`, pairs with `KerpaCounterTemplate`, and backs
   `<kerpa-counter>`.
2. **HTML is the contract.** Slots, refs and list fields in markup generate the
   TypeScript interfaces; classes never redeclare them.
3. **Composition over inheritance.** A template may contain custom elements;
   the mapper never inlines them.
4. **Convention over configuration.** `data-slot`, `data-ref`, `data-bind`,
   `data-each`, `data-item`, `data-key`, `data-page`; only `data-page` is an
   override.
5. **Small programs.** Discovery, parsing, typing, protocol and insertion stay
   separate files with one reason to change each.
6. **One concern, one base class.** Every framework concern gets a base
   (`BaseTemplate`, `BaseElement`, `BaseQuery`, `BaseAction`, `BaseEvent`,
   `BaseUiEvent`, `BaseReader`, `BaseTransport`, `BaseController`, ...) before
   it gets call sites.
7. **Fail loudly at build time and startup.** Mismatched template ids, invalid
   slots, undeclared events and circular list imports fail fast.
8. **No global store in components.** Data and capability handles come down from
   above.

## Framework prerequisites

The mapper generates contracts. It cannot supply a runtime. These pieces must
land before the Mocho migration, or every migrated template will re-invent them
in application code.

| Prerequisite                                                    | Base owner                                                | Developer doc | Why the migration needs it                                          |
| --------------------------------------------------------------- | --------------------------------------------------------- | ------------- | ------------------------------------------------------------------- |
| `Reader` / `Loader` / `Writer` / `Transport` capability handles | `BaseReader`, `BaseLoader`, `BaseWriter`, `BaseTransport` | §8.3          | Sections and pages stop importing a global store                    |
| `BaseUiEvent<T>` + `static emits`                               | `BaseEvent`, `BaseUiEvent`, `BaseElement`                 | §7.1          | Child-to-parent intent has a type and a startup check               |
| `static on` declarative event map                               | `BaseComponent` / `BaseSection`                           | §7.2          | Pages and sections react to bubbled events without manual wiring    |
| `static attrs` / `static props`                                 | `BaseElement`                                             | §6.1          | Mocho's controls forward and reflect state predictably              |
| Microtask-batched `update()`                                    | `BaseElement`                                             | §6.2          | Multiple property sets collapse into one patch pass                 |
| Controller attachment (`this.use()`)                            | `BaseController`                                          | §7.3          | Focus traps and outside-click behavior are reusable, not copy-paste |
| LIFO effect teardown                                            | `BaseEffect` / `BaseController` / `BaseElement`           | §7.3          | Subscriptions and listeners cannot leak across route changes        |
| Keyed reconciliation (`data-key`)                               | `BaseTemplate`                                            | §6.4          | Cart lines and product grids reuse instances instead of rebuilding  |
| `adopt()` for authored Light-DOM children                       | `BaseLayout` / `BaseSection`                              | §6.3          | Dialog and panel templates can wrap slotted markup                  |
| Removal of global store access                                  | `BasePage` / `BaseSection`                                | §1, §8.3      | The whole point of the capability model                             |

If these are not in place, stop the migration and finish them first. A typed
template over an untyped runtime is only a prettier version of the old pattern.

## Base class hierarchy

The layer order is:

```text
BaseTemplate<TData>
  └─ BaseElement<TData, TRefs>
      └─ BaseComponent<TData, TRefs>
          └─ BaseSection<TData, TRefs>
              └─ BaseLayout<TData, TRefs>
                  └─ BasePage<TData, TRefs>
                      └─ BaseApp
```

`BaseRouter` is **not** in that chain. It is a provider that owns URL
synchronization and hands route parameters to pages; it is not a page and must
not inherit page permissions.

Notes:

- `BaseTemplate` is a controller, not an `HTMLElement`. The first edge means
  "every element layer owns a template"; from `BaseElement` down the edges are
  real inheritance.
- `BaseComponent` is the seam between an atomic element and a stateful section:
  it composes other Kerpa elements but owns no route, page state or command
  transport.
- Each layer only widens permissions in the direction the developer doc allows:
  elements read their own `attrs`/`props`, sections receive `Reader`, pages hold
  `Query` state and `Transport`, the app owns configuration, the router owns the
  URL.

Event naming: `BaseEvent` is the root event type; `BaseUiEvent<T>` is the typed,
upward UI event (`BaseUiEvent<{ step: number }>`). The developer doc calls the
latter `UiEvent<T>`; this plan prefixes it to keep the base-class convention.

Every other concern follows the same rule:

| Concern                 | Base class                                                            | Role                                                       |
| ----------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------- |
| Queries and projections | `BaseQuery<T>`, `BaseSelector<TIn, TOut>`                             | Read-only async data and memoized derivations              |
| Commands                | `BaseCommand<TPayload, TResult>`                                      | Mutations, optimistic updates, invalidation                |
| Actions                 | `BaseAction`                                                          | Stateless, one-shot event handlers                         |
| Events                  | `BaseEvent`, `BaseUiEvent<T>`                                         | Typed upward intent with a stable `eventName`              |
| Capability handles      | `BaseReader<T>`, `BaseLoader<T>`, `BaseWriter<T>`, `BaseTransport<C>` | Least-privilege access to state and network                |
| Persistence             | `BaseSetting<T>`                                                      | Schema-validated local preferences                         |
| Controllers             | `BaseController`                                                      | Reusable host behavior composed from effects               |
| Effects                 | `BaseEffect`                                                          | Leaf, lifecycle-bound resource with deterministic disposal |
| URLs                    | `BaseRouter`                                                          | `window.location` ↔ route parameters                       |

The rule is intentionally open-ended: a new concern gets a base class in
`@kerpa/core` before it gets a call site in application code.

### Controllers vs. effects

Both exist. They are not interchangeable:

- **`BaseEffect`** is a leaf resource: a subscription, timer, observer or DOM
  listener with a single `dispose()`. It has no host abstraction and no
  behavior beyond attach/detach.
- **`BaseController`** is a reusable behavior attached to a host element: focus
  trap, outside-click dismissal, drag, popover positioning, form validation. It
  usually owns one or more effects and exposes methods to the host.

`this.effect(...)` registers a leaf. `this.use(new FocusTrapController(host))`
attaches a controller. Both are disposed LIFO on disconnect and both are
idempotent on re-mount.

Do not model a controller as an effect: a behavior with several resources needs
its own lifecycle. Do not model an effect as a controller: a one-off listener
does not need a host abstraction.

Naming: `FocusTrapController`, `OutsideClickController`, `DragController` extend
`BaseController`; `StoreSubscriptionEffect`, `ResizeEffect` extend `BaseEffect`.

## Canonical walkthrough: `kerpa-counter`

This is the developer doc's counter, restated as the plan's reference
implementation. Every later migration step is judged against it.

### 1. Markup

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

### 2. Generated contract

The mapper emits both interfaces. `data-slot` produces `*Data`; `data-ref`
produces `*Refs` with the tag's DOM interface.

```ts
export interface KerpaCounterData {
  label: string;
}

export interface KerpaCounterRefs {
  label: HTMLSpanElement;
  inc: HTMLButtonElement;
}
```

### 3. Template class

`BaseTemplate` applies `data-slot` text and `data-bind` operations by default, so
the counter template needs no override:

```ts
// kerpa-counter.template.ts
import { BaseTemplate } from "@kerpa/core";
import counterTpl, { type KerpaCounterData } from "./kerpa-counter.template.html";

export class KerpaCounterTemplate extends BaseTemplate<KerpaCounterData> {
  constructor(tpl: HTMLTemplateElement = counterTpl) {
    super(tpl);
  }
}
```

Override `patch()` only for formatting or DOM work the directives cannot
express, and call `super.patch()` first so standard slots and bindings still
apply:

```ts
patch(root: ParentNode, data: KerpaCounterData): void {
  super.patch(root, data);
  root.querySelector('[data-slot="total"]')!.textContent = formatMoney(data.total);
}
```

The developer doc's counter overrides `patch()` to write `label`; that write is
redundant with `data-bind="label"` and exists there to show the hook. The
default path is the canonical one.

### 4. Element class

```ts
// kerpa-counter.element.ts
import { BaseElement, BaseUiEvent } from "@kerpa/core";
import { KerpaCounterTemplate } from "./kerpa-counter.template";
import type { KerpaCounterData, KerpaCounterRefs } from "./kerpa-counter.template.html";

export class CounterIncrement extends BaseUiEvent<{ step: number }> {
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

  // `static attrs` installs runtime accessors, but TypeScript cannot infer
  // instance members from statics. Every generated accessor needs a declare.
  declare count: number;
  declare step: number;

  build(): void {
    this.refs.inc.setAttribute("aria-label", "Increment counter");
  }

  onIncClick(): void {
    const step = this.step || 1;
    this.count = (this.count || 0) + step;
    this.emit(new CounterIncrement({ step }));
  }

  update(): void {
    this.patch({ label: `Count: ${this.count ?? 0}` });
  }
}

BaseElement.define(KerpaCounter);
```

### 5. Usage

```html
<kerpa-counter count="0" step="1"></kerpa-counter>
```

Acceptance for this walkthrough: `typecheck` resolves `KerpaCounterData` and
`KerpaCounterRefs` without a hand-written interface, `this.refs.inc` is an
`HTMLButtonElement`, `onIncClick` is wired and cleaned up automatically, and
dispatching an event absent from `static emits` fails at startup.

## Target file layout

Filenames are kebab dotted. The stem is the template id; the suffix names the
layer. Class names stay PascalCase.

```text
src/
  index.html                              # document shell + <mocho-app> only
  app/lib/
    templates/
      app/
        mocho-app.template.html
        mocho-app.app.ts                  # MochoApp
      layout/
        mocho-appbar.template.html
        mocho-appbar.layout.ts            # MochoAppbar
        mocho-sidebar.template.html
        mocho-sidebar.layout.ts           # MochoSidebar
      pages/
        mocho-sell.template.html
        mocho-sell.template.ts            # MochoSellTemplate
        mocho-sell.page.ts                # MochoSellPage
      sections/
        mocho-cart.template.html
        mocho-cart.template.ts            # MochoCartTemplate
        mocho-cart.section.ts             # MochoCart
      elements/
        mocho-button.template.html
        mocho-button.element.ts           # MochoButton
      rows/
        mocho-cart-line.template.html
        mocho-cart-line.template.ts       # MochoCartLineTemplate
        mocho-cart-line.element.ts        # MochoCartLine
    queries/
      active-cart.query.ts                # ActiveCartQuery
    commands/
      complete-sale.command.ts            # CompleteSaleCommand
    events/
      line-remove.event.ts                # LineRemove
```

Suffixes:

| Suffix           | Base                  | Example                         |
| ---------------- | --------------------- | ------------------------------- |
| `.template.html` | none (markup)         | `mocho-cart-line.template.html` |
| `.template.ts`   | `BaseTemplate<TData>` | `MochoCartLineTemplate`         |
| `.element.ts`    | `BaseElement`         | `MochoButton`                   |
| `.component.ts`  | `BaseComponent`       | `MochoCombobox`                 |
| `.section.ts`    | `BaseSection`         | `MochoCart`                     |
| `.layout.ts`     | `BaseLayout`          | `MochoSidebar`                  |
| `.page.ts`       | `BasePage`            | `MochoSellPage`                 |
| `.app.ts`        | `BaseApp`             | `MochoApp`                      |
| `.router.ts`     | `BaseRouter`          | `KerpaRouter`                   |
| `.query.ts`      | `BaseQuery`           | `ActiveCartQuery`               |
| `.command.ts`    | `BaseCommand`         | `CompleteSaleCommand`           |
| `.event.ts`      | `BaseUiEvent`         | `LineRemove`                    |
| `.action.ts`     | `BaseAction`          | `SelectProductAction`           |

Rules:

- `<filename>.template.html` must contain `<template id="<filename>">`.
  Mismatch is diagnostic `1007`.
- A row or primitive is a custom element, so its host class is `.element.ts`
  (or `.component.ts` when it composes children). Its `.template.ts` sibling
  extends `BaseTemplate<TData>`.
- New pages are injected into the nearest `index.html`; shared components use
  `data-page` only when intentionally rendered elsewhere.
- A page file contains structural chrome (`data-ref`); lists render row
  templates by template id.
- Imports come from `@kerpa/core`, not relative files. The desktop app's current
  `src/app/lib/*` bases are transitional.
- Existing `src/app/lib/templates/UserCardTemplate.ts` becomes
  `user-card.template.ts`; `UserCardData` continues to be generated.

## Directive contract

Directives are core syntax. The mapper generates types and validates; the
runtime applies them. No directive is re-implemented per component.

| Directive          | Declares                                 | Typed output                                                             | Owned by         | Applied by                                   |
| ------------------ | ---------------------------------------- | ------------------------------------------------------------------------ | ---------------- | -------------------------------------------- |
| `data-slot`        | A field in the template's data contract  | `*Data` field (`string` by default, `:number`, `:boolean`)               | Mapper           | `BaseTemplate.patch()`                       |
| `data-ref`         | A named node for typed lookup            | `*Refs` field (`HTMLButtonElement`, ...)                                 | Mapper           | `BaseElement` ref cache; `on<Ref><Event>`    |
| `data-bind`        | A DOM update instruction                 | No new type; target must resolve against `*Data`, never a ref or literal | Mapper validates | `BaseTemplate.patch()`                       |
| `data-each`        | A collection field                       | `field: ChildData[]`                                                     | Mapper           | `BaseTemplate` reconciliation                |
| `data-item`        | The full child template id used per row  | Resolved `ChildData` import; unresolved id is `1014`                     | Mapper           | `BaseTemplate` / element factory             |
| `data-key`         | The stable key on the child data         | Required on every `data-each`; must exist on child `*Data`               | Mapper           | `BaseTemplate` reconciliation                |
| `data-page`        | The page file that receives the template | None                                                                     | Vite plugin      | `transformIndexHtml` / `writeBundle`         |
| `data-slot-target` | A named Light-DOM adoption target        | None                                                                     | Runtime          | `BaseLayout.adopt()` / `BaseSection.adopt()` |

`data-item` references the **full template id**:

```html
<dl data-each="items" data-item="mocho-stat"></dl>
```

not `data-item="stat"`. The full id is the same string used by
`<mocho-stat>` and `mocho-stat.template.html`, so resolution stays mechanical.
The developer doc's example uses the full id.

### `data-bind` grammar

`data-bind` is runtime-owned. A bare field means text content; the suffix after
`:` selects the operation.

| Binding                    | Operation            |
| -------------------------- | -------------------- |
| `name`                     | text content         |
| `qty:show`                 | toggle visibility    |
| `id:attr:data-id`          | set an attribute     |
| `amount:prop:value`        | set a property       |
| `soldOut:class:opacity-50` | toggle a class       |
| `cardPct:style:width`      | set a style property |
| `icon:html`                | set trusted HTML     |

Multiple bindings are comma-separated:
`data-bind="name, qty:show, id:attr:data-id"`.

The mapper does not execute bindings. Every binding field must exist in `*Data`
(from `data-slot` or `data-each`); a missing target is a build error (`1013`).
Bindings may not read `this.refs`, literals or expressions. Static values belong
in plain HTML attributes. DOM writes stay in `BaseTemplate.patch()`.

## Generated contract details

### `*Data`

```html
<template id="user-card">
  <h3 data-slot="name"></h3>
  <span data-slot="qty:number"></span>
  <span data-slot="active:boolean"></span>
</template>
```

→

```ts
export interface UserCardData {
  name: string;
  qty: number;
  active: boolean;
}
```

### `*Refs`

Every `data-ref` becomes a typed field. The tag decides the interface:

| Markup                         | Generated field             |
| ------------------------------ | --------------------------- |
| `<button data-ref="inc">`      | `inc: HTMLButtonElement`    |
| `<span data-ref="label">`      | `label: HTMLSpanElement`    |
| `<input data-ref="control">`   | `control: HTMLInputElement` |
| `<select data-ref="status">`   | `status: HTMLSelectElement` |
| `<mocho-cart data-ref="cart">` | `cart: HTMLElement`         |

Custom-element refs stay `HTMLElement`. The template contract never imports the
element class, so there is no template → class → template type cycle. Normal
communication with a child is props down and events up; a parent must not reach
into a child's methods through a ref.

For the rare case where a parent genuinely needs the child's API, `BaseElement`
provides one typed escape hatch:

```ts
const cart = this.refAs(MochoCart, "cart");
```

`refAs` checks the constructor at runtime and returns the narrowed instance. The
generated ref stays `HTMLElement`, the cast happens once at the boundary, and the
ref name is still checked against `*Refs`. SVG and other non-HTML namespace tags
default to `Element`.

### Lists

```html
<dl data-each="items" data-item="mocho-stat" data-key="id"></dl>
```

→

```ts
import type { MochoStatData } from "./mocho-stat.template.html";

export interface MochoStatListData {
  items: MochoStatData[];
}
```

The mapper derives the import path from the id, so ids must be globally unique
and filenames must match ids (`1006`, `1007`). A cycle is `1008`.

`data-key` is required on every `data-each`. The key must be a field on the item
data type; a missing or invalid key is `1011`. Index-key fallback is not
supported because it silently breaks reordering. A `data-item` that does not
resolve to a discovered template is `1014`.

## Diagnostics and ownership

`1004`–`1009` follow the developer doc exactly; `1001`–`1003` are the existing
mapper codes. `1010`–`1014` are mapper-local rules the developer doc does not yet
assign; they keep the doc's range unchanged and should be backfilled into the doc
later. Codes are stable once published.

| Code   | Rule                                            | Owner              | Status today                |
| ------ | ----------------------------------------------- | ------------------ | --------------------------- |
| `1001` | The file has no `<template>` element            | Mapper             | Implemented                 |
| `1002` | The file has more than one `<template>` element | Mapper             | Implemented                 |
| `1003` | The `<template>` element has no `id`            | Mapper             | Implemented                 |
| `1004` | Duplicate slot declaration                      | Mapper             | Implemented                 |
| `1005` | Invalid slot type                               | Mapper             | Implemented                 |
| `1006` | Duplicate template id across files              | Mapper / discovery | Implemented (`Pages.check`) |
| `1007` | Filename / id mismatch                          | Mapper / discovery | Implemented                 |
| `1008` | Circular `data-each` / `data-item` import       | Mapper             | Implemented (`Pages.check`) |
| `1009` | Undeclared event emission                       | Runtime / startup  | Implemented (`@kerpa/core`) |
| `1010` | Invalid slot name                               | Mapper             | Implemented (renumbered)    |
| `1011` | Missing or invalid `data-key`                   | Mapper             | Implemented                 |
| `1012` | Duplicate `data-ref` name                       | Mapper             | Implemented                 |
| `1013` | `data-bind` target absent from `*Data`          | Mapper             | Implemented                 |
| `1014` | Unresolved `data-item` template                 | Mapper             | Implemented (`Pages.check`) |

`1009` is deliberately **not** a content-mapper diagnostic. The mapper never
sees `static emits`; `BaseElement.define()` and `emit()` enforce it at startup.
`1009` also stays out of `kerpa check`: the Vite pass validates templates, not
TypeScript source.

### Renumbering table

| Code   | Current meaning   | Target meaning                         |
| ------ | ----------------- | -------------------------------------- |
| `1004` | Invalid slot name | Duplicate slot                         |
| `1005` | Invalid slot type | Invalid slot type                      |
| `1006` | Duplicate slot    | Duplicate template id                  |
| `1007` | —                 | Filename / id mismatch                 |
| `1008` | —                 | Circular list import                   |
| `1009` | —                 | Undeclared event (runtime / startup)   |
| `1010` | —                 | Invalid slot name                      |
| `1011` | —                 | Missing or invalid `data-key`          |
| `1012` | —                 | Duplicate `data-ref` name              |
| `1013` | —                 | `data-bind` target absent from `*Data` |
| `1014` | —                 | Unresolved `data-item` template        |

Migration rule: change the implementation and tests in one commit, and add the
renumbering note to release notes. Do not run both schemes at once.

## Layer migration matrix

Template group → base class → generated types → events → state handle.

| Template group    | Example                             | Base            | Generated                                 | Outbound events                      | State handle                                    |
| ----------------- | ----------------------------------- | --------------- | ----------------------------------------- | ------------------------------------ | ----------------------------------------------- |
| App root          | `mocho-app` → `MochoApp`            | `BaseApp`       | `MochoAppData` / `MochoAppRefs`           | App-level lifecycle events only      | Owns config, theme, router, singleton services  |
| Layout            | `mocho-sidebar` → `MochoSidebar`    | `BaseLayout`    | `MochoSidebarData` / `MochoSidebarRefs`   | `SidebarToggle`                      | `Loader<T>` for cache warming; no commands      |
| Page              | `mocho-sell` → `MochoSellPage`      | `BasePage`      | `MochoSellData` / `MochoSellRefs`         | `CheckoutRequest`, `SearchSubmit`    | `Reader<T>` + `Transport<C>`; calls `this.do()` |
| Section           | `mocho-cart` → `MochoCart`          | `BaseSection`   | `MochoCartData` / `MochoCartRefs`         | `LineRemove`, `CartLineRemoveIntent` | `Reader<ActiveCart>`; no transport              |
| Control           | `mocho-input` → `MochoInput`        | `BaseComponent` | `MochoInputData` / `MochoInputRefs`       | `InputChange`, `InputSubmit`         | Own `attrs` / `props` only                      |
| Primitive control | `mocho-button` → `MochoButton`      | `BaseElement`   | `MochoButtonData` / `MochoButtonRefs`     | `ButtonSelect`                       | Own `attrs` / `props` only                      |
| Row / item        | `mocho-cart-line` → `MochoCartLine` | `BaseElement`   | `MochoCartLineData` / `MochoCartLineRefs` | `LineRemove`                         | None; parent assigns `data`                     |
| Pure presentation | `mocho-badge` → `MochoBadge`        | `BaseElement`   | `MochoBadgeData` / `MochoBadgeRefs`       | None                                 | None                                            |

Conventions:

- `MochoX` ↔ `<mocho-x>` ↔ `mocho-x.template.html` ↔ `MochoXData` /
  `MochoXRefs`.
- Pages override `build()` to hand `Reader` handles to child sections and
  `static on` to handle bubbled events.
- Sections override `build()` / `update()` and never import a store.
- Rows receive data through `props` and are keyed by `data-key`. They never
  subscribe to anything, and they are always `BaseElement` with a `*Template`
  sibling — never `BaseSection`.
- Controls use `static attrs` / `static props` and convention handlers
  (`onIncClick`) instead of bespoke reflection.

Shared types live next to their owner, not in a global `types.ts`:

```text
rows/mocho-cart-line.template.html    -> MochoCartLineData / MochoCartLineRefs
elements/mocho-select.template.html   -> MochoSelectData / MochoSelectRefs
```

## Migration plan

### 0. Baseline and extraction (half a day) — landed

- Add a fixture copy of Mocho's `index.html` to the content-mapper tests.
- Write an extractor: parse the document, write each `<template>` to
  `templates/<group>/<id>.template.html`, preserve inner markup, and
  re-serialize the page without templates.
- Assert the extracted set round-trips: every file parses, every id is unique,
  and re-serialized markup matches modulo indentation.

### 1. Framework prerequisites (the gating phase) — landed

- `@kerpa/core` is a real workspace package, imported by the desktop app as
  `@kerpa/core`; there is no desktop-local shim or re-export.
- `BaseElement`, `BaseComponent`, `BaseSection`, `BaseLayout`, `BasePage`,
  `BaseApp` and `BaseRouter` ship in `@kerpa/core`.
- `BaseEvent`, `BaseUiEvent`, `static emits`, `static on`, `static attrs` /
  `static props`, microtask batching, `BaseController`, `BaseEffect`, LIFO
  teardown and `updateComplete` ship in `@kerpa/core`.
- `BaseReader`, `BaseLoader`, `BaseWriter`, `BaseTransport`, `BaseQuery`,
  `BaseCommand`, `BaseAction` and `BaseSetting` ship in `@kerpa/core`.
- The counter walkthrough is ported end to end and runs in the test suite.
- Gate met: the counter typechecks against generated `*Data` / `*Refs`, emits
  only declared events, and tears down effects and controllers in LIFO order.

See [`../core/README.md`](../core/README.md) for the runtime contract.

### 2. Mapper contract (parallel with phase 1) — landed

- Generate `*Refs` with tag→DOM-interface mapping.
- Generate `*Data` for `data-slot`, `ChildData[]` for
  `data-each` + `data-item`.
- Validate `data-bind`, `data-key` and `data-item` references.
- Implement `1004`–`1008` and the mapper-local `1010`–`1014`.
- Expose all diagnostics through the Vite plugin (`kerpa check`), not a CLI.
- Emit `createTemplate()` / element factory metadata needed for keyed rows.
- Gate: every directive table row has a unit test.

### 3. Primitives and controls (1–2 days) — landed

- Migrate `mocho-badge`, `mocho-sep`, `mocho-empty`, `mocho-stat`,
  `mocho-button`, `mocho-input`, `mocho-checkbox`, `mocho-select`.
- Add `data-slot` to text-only fields; replace hand-written prop declarations
  with `static attrs` / `static props`.
- Rename files to `.element.ts` / `.component.ts` and classes to the PascalCase
  equivalents.
- Gate: `typecheck`, `vp build`, visual diff, and `*Refs` used instead of
  `querySelector` in each class.

Every control above now imports its generated `*Data` / `*Refs`, reads through
`this.refs`, and stamps a `templates/elements/*.template.html` file. The old
`lib/ui/empty.ts` and the four hand-written `components/{button,input,checkbox,
select}.ts` files are gone. `index.html` no longer carries those templates.

### 4. Rows and lists (1–2 days) — landed for the four row types

- Migrate `mocho-product-card`, `mocho-cart-line`, `mocho-nav-item`,
  `mocho-workflow-step`.
- Turn every `data-each` / `data-item` site into a typed collection with
  `data-key`.
- Replace manual list rendering in parents with `BaseTemplate` reconciliation.
- Gate: reordering a list reuses the same DOM nodes; focus stays in the moved
  row; removed rows dispose effects exactly once.

The four rows are `BaseElement`s with their own template files. `patchList()`
now creates a registered custom element when the id is defined, assigns
`el.data`, and reorders with `insertBefore` only when the position changes;
rows without a registered tag still fall back to cloned markup. The remaining
`data-each` sites belong to the section and page templates in phases 5 and 6.

### 5. Sections (2–3 days) — landed

- Migrate `mocho-cart`, `mocho-panel`, `mocho-dialog`, `mocho-workflow`,
  `mocho-product-form`, `mocho-checkout`.
- Replace store reads with `Reader` props and store writes with upward intent
  events.
- Keep cross-template references as custom-element tags; never inline.
- Gate: no section imports a global store; `static on` covers bubbled events.

All six are now `BaseSection`s with their own template files. Panel and dialog
emit `PanelClose` / `DialogClose`, dialog adopts authored children, and workflow
and receipt reconcile their lists through generated `data-each` fields. Cart,
checkout and product-form keep the existing store and emit intent events upward.
The store is reached through `liveUpdates()` and the panel helpers in
`src/lib/ui/runtime.ts`, not through the base class; replacing it with injected
`Reader` handles is the remaining work noted above.

### 6. Pages (2–3 days) — landed

- Migrate the eight page templates onto `BasePage<...>`.
- Wire `Reader` handles in `build()` and invoke `this.do(Command, payload)` from
  `static on` handlers.
- Gate: each page typechecks against generated types and renders empty and
  populated states.

All eight pages are `BasePage`s. Each imports its generated `*Data` / `*Refs`,
patches through `this.refs`, subscribes with `liveUpdates(this)`, and keeps its
panel switching in the shared helpers. The `Reader` / `this.do()` half is still
open with the store work above.

### 7. App, layout and shell (half a day) — landed

- Migrate `mocho-app`, `mocho-appbar`, `mocho-sidebar`, `mocho-paneltabs`.
- Reduce `index.html` to document shell + `<mocho-app>`; templates are
  discovered from `templates/`.
- Verify injection formatting in both `transformIndexHtml` and `writeBundle`.

`mocho-app` is a `BaseApp` that keeps the login and shell branches in one
template and toggles them, instead of replacing its children through
`useTemplate()`. Appbar, sidebar and paneltabs are `BaseLayout`s. `index.html`
contains no `<template>` elements, and the Vite plugin injects all 132 templates
into both the dev response and the build output. The browser registry is ordered
children-first so each parent template upgrades its nested elements.

### 8. Cleanup (half a day) — landed

- Delete transitional `KerpaElement`, local template/page bases and global store
  imports.
- Remove all remaining `<template>` elements from `pos-app/src/index.html`.
- Gate: the success criteria below.

`src/lib/ui/element.ts` and `MochoElement` are deleted, as are the four
hand-written control files and `lib/ui/empty.ts`. `grep` finds no `MochoElement`,
`useTemplate`, `this.ref(`, `this.$(`, `this.$$(` or `this.live` in the app
sources. `index.html` is the document shell plus four root custom elements.
Criterion 5 (no global store in components) is the one success criterion left
open.

## Tooling work items

| Item                                                  | Priority | Status | Notes                                           |
| ----------------------------------------------------- | -------- | ------ | ----------------------------------------------- |
| `*Refs` generation with tag mapping                   | P0       | Done   | `typing.js`; custom elements stay `HTMLElement` |
| `1007`: filename stem equals template id              | P0       | Done   | Mapper and `Pages.check()`                      |
| `1006`: duplicate template id as a diagnostic         | P0       | Done   | `Pages.check()`                                 |
| `1004`–`1005` / `1010`: slot diagnostics renumbered   | P0       | Done   | See renumbering table                           |
| `data-each` / `data-item` array inference             | P1       | Done   | Full template id, typed import                  |
| `1008`: list import cycle detection                   | P1       | Done   | Only with inference                             |
| `1011`–`1014`: key, ref, binding and item diagnostics | P1       | Done   | Build-time only; no deferral                    |
| `kerpa check` inside the Vite plugin                  | P1       | Done   | Dev and build; `kerpa types` reuses the pass    |
| `@kerpa/core` runtime base classes                    | P0       | Done   | `packages/core`; see its README                 |
| Ambient declarations from the CLI                     | P2       | Done   | `kerpa types` writes `src/types/templates.d.ts` |
| `generate-types` CLI                                  | Done     | Done   | Fallback for tools without content mappers      |
| Re-indent injected markup                             | Done     | Done   | `Template.format` + `inject`                    |
| Format-on-write for templates                         | P2       | Open   | Separate from injection formatting              |
| Mapping-free supplemental modules                     | P2       | Open   | Only if a template needs a second module        |

Validation is a shared pass, not a second implementation. The Kerpa Vite plugin
(`@kerpa/content-mapper/vite`) runs `Pages.check()` in `buildStart` and on
`configureServer` for dev; `kerpa types` runs the same pass before writing
`src/types/templates.d.ts`. The pass validates **every discovered template**,
not only the ones imported by the current build, reports each problem with file,
code and position, and fails the build. `vp dev`, `vp build` and `kerpa types`
are the entry points.

`1009` stays out of the Vite pass. The mapper does not parse TypeScript source;
`BaseElement.define()` and `emit()` enforce declared events at startup. This is
the one deliberate exception to build-time failure: static source scanning cannot
prove every dynamic `emit()` call.

The pass shares `Template`/`Pages` with the mapper, so dev, build and type
generation cannot disagree about what is valid. There is no second validator:
the Vite plugin, `kerpa types` and the CLI all call `Pages.check()`.

## Testing strategy and acceptance tests

### Unit and fixture

- **Unit** — parsing, slots, refs, diagnostics, `format` idempotence, `inject`
  indentation (existing `node --test` coverage grows).
- **Fixture** — the Mocho corpus as a snapshot test; failures point at one file
  instead of a 1,900-line document.
- **Build** — `vp build` with the fixture against a golden `index.html`,
  including blank lines and indentation.
- **Browser** — every template id appears exactly once in the DOM, and each
  custom element upgrades.

### Acceptance: `*Refs`

- Every `data-ref` in every template appears in the generated `*Refs` with the
  expected DOM interface.
- `this.refs.inc` is typed `HTMLButtonElement` in the counter fixture; a
  deliberate `this.refs.inc.value` access is a type error.
- A ref that is not declared in markup has no `*Refs` field, so using it is a
  type error rather than a runtime `undefined`.
- Custom-element refs stay `HTMLElement`; `this.refAs(MochoCart, "cart")` returns
  the narrowed instance and throws if the node is not a `MochoCart`.
- Duplicate `data-ref` names fail with `1012`.

### Acceptance: keyed reconciliation

- Updating a `data-each` array reorders existing nodes instead of recreating
  them: node identity (`===`) is preserved for unchanged keys.
- Focus, selection and CSS transitions survive a reorder.
- Removing a row fires `disconnectedCallback` once and disposes its effects in
  LIFO order.
- Changing only one row's data patches only that row.
- `data-key` is required on every `data-each`; an absent key or a key missing
  from the child `*Data` fails with `1011`.

### Acceptance: no global store

- A lint rule (or a package-boundary check) rejects imports of `store` from
  components, sections and elements.
- `BaseSection` and `BaseElement` cannot reach `Transport`; only `BasePage` can
  call `this.do()`.
- The counter, cart and sell-page fixtures pass with `Reader` handles injected
  through `props` and no module-level singleton.
- A section test runs with a stub `Reader` and no application bootstrap.

### Acceptance: events and startup

- Emitting a `BaseUiEvent` absent from `static emits` throws in development
  (`1009`).
- `static on` maps `LineRemove.eventName` and `"keydown:Escape"` to handlers.
- Convention handlers (`onIncClick`) bind from `data-ref` and unbind on
  disconnect.

### Acceptance: build-time validation

- `kerpa check` validates all discovered templates on `vp dev` and `vp build`.
- An unknown `data-bind` target fails with `1013`; there is no warn-only path.
- An unresolved `data-item` fails with `1014`; a list cycle fails with `1008`.
- A diagnostic names the file, code and position.
- No validation logic lives outside the Vite plugin.

## Decisions

All previously open decisions are resolved. Changing one requires a developer doc
update and a plan revision.

| #   | Decision                                                                                  | Consequence                                                                            |
| --- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1   | Custom-element refs stay `HTMLElement`; `BaseElement.refAs(Type, name)` is the only cast. | No template → class → template cycle, no new directive; child APIs stay a last resort. |
| 2   | `data-item` uses the full template id.                                                    | Developer doc example updated; mapper resolution is mechanical.                        |
| 3   | `data-bind` is strict.                                                                    | Unknown targets are build errors (`1013`); no runtime deferral.                        |
| 4   | Invalid slot names keep mapper-local `1010`.                                              | Developer doc `1004`–`1009` semantics stay unchanged.                                  |
| 5   | `data-key` is required on every `data-each`.                                              | Missing or invalid key is `1011`; no index fallback.                                   |
| 6   | Rows are `BaseElement` with a `*Template` sibling.                                        | Rows never use `BaseSection`; stateful composition belongs to sections.                |
| 7   | `kerpa check` validates every discovered template on dev and build.                       | `1009` stays startup-only; no source scanning, CLI or bin.                             |
| 8   | Duplicate `data-ref` names are a diagnostic.                                              | `1012`; no last-one-wins.                                                              |
| 9   | `@kerpa/core` is a real package now.                                                      | No desktop-local re-export; imports are `@kerpa/core`.                                 |
| 10  | `data-bind` reads `*Data` only.                                                           | No refs, literals or expressions; static values use HTML attributes.                   |

## Non-goals

- Re-implementing Mocho's component behaviour or its store.
- Generating classes from templates. The mapper generates **types and
  metadata**; classes stay hand-written and explicit.
- Runtime template parsing in the browser. Templates are build artefacts.
- Inlining nested templates. Composition stays at the custom-element boundary.
- Keeping the transitional `KerpaElement` global-store pattern alive behind a
  compatibility flag.

## Success criteria

1. `pos-app/src/index.html` contains no `<template>` elements.
2. Every template file has a unique id that matches its filename.
3. Every template generates both `*Data` and `*Refs`; classes import them and
   declare no duplicate shapes.
4. Every `data-each` is typed as `ChildData[]`, keyed by `data-key`, and
   reconciles by instance reuse.
5. No component, section or element imports a global store; only pages hold
   `Transport`.
6. Every emitted event is declared in `static emits` and fails fast otherwise.
7. `vp build` output is stable and correctly indented on repeated runs.
8. Diagnostics `1004`–`1009` match the developer doc, `1001`–`1003` remain the
   mapper's structural codes, and `1010`–`1014` cover the mapper-local rules;
   `kerpa check` reports the same codes on `vp dev` and `vp build`.
9. Every `data-bind` target and `data-key` resolves to `*Data`, and duplicate
   `data-ref` names fail at build time.
10. The counter walkthrough works exactly as documented: generated contract,
    convention handlers, surgical patching, typed event.
