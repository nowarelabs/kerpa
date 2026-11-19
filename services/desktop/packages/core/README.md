# `@kerpa/core`

Runtime base classes for the Kerpa framework. Build-time types and validation
come from [`@kerpa/content-mapper`](../content-mapper/README.md); this package
never parses `.template.html`, never runs a CLI, and never imports a DOM
implementation. Browsers provide the globals; tests install a DOM before the
module is evaluated.

The normative target is
[`kerpa_framework_developer_documentation.md`](../../kerpa_framework_developer_documentation.md).
The ordered migration plan is
[`content-mapper/next-steps.md`](../content-mapper/next-steps.md).

## The base chain

```text
BaseTemplate<TData>
BaseElement<TData, TRefs>
  └─ BaseComponent<TData, TRefs>
       └─ BaseSection<TData, TRefs>
            └─ BaseLayout<TData, TRefs>
                 └─ BasePage<TData, TRefs>
                      └─ BaseApp<TData, TRefs>
```

`BaseRouter` is a service the app owns, not a layer in this chain.

Each layer only widens capability. Elements read their own `attrs`/`props` and
patch their own DOM. Components compose child elements. Sections receive
`Reader` handles and write child properties. Layouts own structural slots and
Light-DOM adoption. Pages read route state, hold a `Transport`, and invoke
`Command`s. Apps own app-wide services, theme and router configuration.

## The counter walkthrough

The executable version lives in
[`test/fixtures/counter`](./test/fixtures/counter). The template:

```html
<!-- kerpa-counter.template.html -->
<template id="kerpa-counter">
  <div class="flex items-center gap-2 p-4">
    <span data-ref="label" data-slot="label" data-bind="label"></span>
    <button data-ref="inc" type="button">+1</button>
  </div>
</template>
```

The mapper generates both interfaces, so no hand-written contract is needed:

```ts
export interface KerpaCounterData {
  label: string;
}

export interface KerpaCounterRefs {
  label: HTMLSpanElement;
  inc: HTMLButtonElement;
}
```

The template class is usually empty. `BaseTemplate` already applies `data-slot`
and `data-bind`; override `patch()` only for formatting or DOM work the
directives cannot express, and call `super.patch()` first.

```ts
// kerpa-counter.template.ts
import { BaseTemplate } from "@kerpa/core";

import counterTpl, { type KerpaCounterData } from "./kerpa-counter.template.html";

export class KerpaCounterTemplate extends BaseTemplate<KerpaCounterData> {
  constructor(template: HTMLTemplateElement = counterTpl) {
    super(template);
  }
}
```

```ts
// kerpa-counter.element.ts
import { BaseElement, BaseUiEvent } from "@kerpa/core";

import { KerpaCounterTemplate } from "./kerpa-counter.template.js";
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

  // Static declarations install the accessors at runtime, but TypeScript cannot
  // infer instance members from them. Declare each one for the instance type.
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

```html
<kerpa-counter count="0" step="1"></kerpa-counter>
```

The developer doc writes this example without `declare count/step`. That
version does not typecheck; the `declare` lines are required, not stylistic.

## `BaseElement`

`BaseElement<TData, TRefs>` extends `HTMLElement`.

### Template stamping and refs

On the first connection the base class clones `static template.content` into
the host with `replaceChildren`, upgrades nested custom elements, caches every
`data-ref` by name, wires conventional listeners, and calls `build()` exactly
once. A re-mount re-wires listeners, re-attaches effects and skips the stamp.

`refs` is the generated `*Refs` object. `refAs(Type, name)` checks the
constructor and narrows:

```ts
const button = this.refAs(HTMLButtonElement, "inc");
```

### Attributes and properties

```ts
static attrs = {
  count: { type: Number, reflect: true },
  step: { type: Number },
} as const;

static props = {
  cart: { default: () => [] as CartLine[] },
} as const;
```

- `type` is `String`, `Number`, `Boolean` or a converter function. Default is
  `String`.
- `attr` overrides the kebab-cased attribute name.
- `reflect` writes property changes back to the attribute.
- `default` supplies the absent-attribute value; otherwise `Number` is `0`,
  `Boolean` is `false` and `String` is `""`.
- `static props` are JavaScript-only and never appear in `observedAttributes`.
- A name may appear in only one of `attrs` and `props`. `data`, `refs`, `build`
  and `update` are reserved.

Accessors are installed on the prototype by `define()` and again lazily in the
constructor, so both `BaseElement.define(KerpaCounter)` and
`KerpaCounter.define()` work. Registration validates `static emits` and rejects
a `static tag` that disagrees with `static template.id`.

### Update lifecycle

`build()` runs once. Later changes batch into one microtask update per frame:

```text
setter / attribute -> willUpdate(changed)  (synchronous, may clamp)
                   -> queueMicrotask
                   -> update(changed)      (default: patch(this.data))
                   -> updated(changed)
```

- `requestUpdate()` adds a changed name manually.
- `flush()` runs a queued update synchronously, useful before measuring.
- `updateComplete` resolves after the pending update, and also when a
  disconnect cancels it.
- `disconnectedCallback` detaches every attachment LIFO, unwires listeners,
  clears queued work and settles `updateComplete`.
- `guard(fn)` drops continuations from a stale mount generation.

### Convention listeners

`on<Ref><Event>` methods are discovered on the class hierarchy and bound to the
matching `data-ref`:

```ts
onIncClick(): void {}       // refs.inc, "click"
onFormSubmit(): void {}     // refs.form, "submit"
```

`static on` is the declarative alternative and also supports keyboard filters:

```ts
static on = {
  "kerpa:cart-line-remove": "onLineRemove",
  "keydown:Escape": "close",
} as const;
```

Only `keydown:<key>`, `keyup:<key>` and `keypress:<key>` treat the colon as a
key filter. Any other colon-containing name (for example
`kerpa:line-remove`) is a literal event type.

Listeners are removed explicitly on disconnect. Linkedom ignores the
`AbortSignal` option for `addEventListener`, so relying on it would leak
listeners in tests.

## Events and diagnostic `1009`

```ts
export class LineRemove extends BaseUiEvent<{ id: string }> {
  static readonly eventName = "kerpa:line-remove";
}
```

- `BaseEvent<TDetail>` is the root: requires `static eventName`, builds the
  `CustomEvent`, and defaults to `bubbles: false`, `composed: true`.
- `BaseUiEvent<TDetail>` is the upward intent: `bubbles: true` and never
  cancelable.
- `static emits` is the full outbound contract. `define()` validates it and
  `emit()` throws diagnostic `1009` for an event class that is not listed.

`1009` is runtime-only. The content mapper never reads TypeScript source and
`kerpa check` validates templates only.

## Effects and controllers

`BaseEffect` is one resource with `activate(host, signal)` returning a disposal.
`BaseController` is a reusable behavior with its own LIFO attachment list.
Both attach after connection and detach on disconnect.

```ts
class FocusTrap extends BaseController<HTMLElement> {
  protected onAttach(host: HTMLElement, signal: AbortSignal): void {
    this.effect(() => {
      host.addEventListener("keydown", this.onKey, { signal });
      return () => host.removeEventListener("keydown", this.onKey);
    });
  }

  private onKey = (event: Event): void => {
    // ...
  };
}

class CartDialog extends BaseElement {
  static tag = "kerpa-cart-dialog";

  build(): void {
    this.use(new FocusTrap());
  }
}
```

Registration order is attachment order; teardown is exactly LIFO across the
element's own effects and controllers. Effects are idempotent and re-attach on
re-mount in their original order.

## Templates, bindings and keyed lists

`BaseTemplate<TData>` reads directives once per DOM root, caches them, and
patches in place. It never re-serializes markup, so focus, scroll position and
text selection survive updates.

| Directive                       | Effect                                             |
| ------------------------------- | -------------------------------------------------- |
| `data-slot="name"`              | Writes `format(data.name)` as text content         |
| `data-bind="name"`              | Writes `data.name` as text content                 |
| `data-bind="name:show"`         | Toggles `hidden`                                   |
| `data-bind="name:attr:target"`  | Sets/removes an attribute                          |
| `data-bind="name:prop:target"`  | Assigns a DOM property                             |
| `data-bind="name:class:target"` | Toggles a class                                    |
| `data-bind="name:style:target"` | Sets/removes a style property                      |
| `data-bind="name:html"`         | Assigns `innerHTML`                                |
| `data-each="field"`             | Reconciles `data.field` into child custom elements |
| `data-item="tag-or-id"`         | The child element to create per row                |
| `data-key="field"`              | Required stable key on each child data object      |

A node with both `data-slot` and `data-bind` is owned by the binding, so the
slot does not also write text.

Lists create instances of the registered row element, set `el.data = item`, and
move existing nodes when keys reorder. A row whose data object is unchanged is
not reassigned. Removed keys have their nodes removed and their internal key
record dropped. Missing, duplicate or absent keys fail loudly, and an
unregistered `data-item` tag is a startup error.

```
<div data-each="lines" data-item="mocho-cart-line" data-key="id"></div>
```

`patch()` does not descend into nested custom elements, so a row's own slots are
never written with its parent's data.

## State and capability handles

All handles derive from `Readable<T>`:

| Handle               | Capability                              | Typical owner       |
| -------------------- | --------------------------------------- | ------------------- |
| `BaseQuery<T>`       | Fetch, dedupe, cache, invalidate        | App / page          |
| `BaseSelector<I, O>` | Pure memoized projection over readables | App / page          |
| `BaseReader<T>`      | Read + subscribe                        | Elements / sections |
| `BaseLoader<T>`      | Warm the cache, read status             | Layouts / router    |
| `BaseWriter<T>`      | Synchronous cache writes                | Commands            |
| `BaseTransport<C>`   | Invoke commands                         | Pages               |

`BaseQuery.ensure()` joins an in-flight request and respects `staleTime`;
`refresh()` forces a fetch; `setData()` writes the cache; `invalidate()` marks it
stale; `reset()` clears it. Subclasses implement `fetch(signal)`.

```ts
class ActiveCartQuery extends BaseQuery<Cart> {
  protected fetch(signal: AbortSignal): Promise<Cart> {
    return api.cart(signal);
  }
}
```

`BaseSetting<T>` is a validated, persisted local preference. It uses
`localStorage` when available, falls back to process memory, and accepts an
explicit `StorageLike` for tests. Invalid stored values fall back to the default
rather than throwing.

## Commands and transport

`BaseCommand<TPayload, TResult, C>` implements `execute(payload, context)` and
may also implement `optimistic(payload)` and `invalidate()`. Concurrency is a
class-level policy:

| Policy     | Behavior                                  |
| ---------- | ----------------------------------------- |
| `parallel` | Every call starts (default)               |
| `queue`    | Calls run in invocation order             |
| `replace`  | A new call aborts the previous one        |
| `drop`     | A new call joins the in-flight invocation |

`BasePage.do(command, payload)` runs a command through the page's transport and
calls `on<Command>Success(result, payload)` or `on<Command>Error(error, payload)`
when those methods exist. A missing `on<Command>` hook is fine; a missing
transport is an error.

## Router

`BaseRouter` is an abstract service, not an element. It reads and writes a
`WindowLike`, resolves the current route in `start()` and on `popstate`, and
notifies `subscribe()` listeners. Subclasses implement `onRoute(route)`.
Inject a fake `WindowLike` in tests.

## Registration

```ts
BaseElement.define(KerpaCounter); // or KerpaCounter.define()
```

Registration is idempotent and validates tag/template agreement and
`static emits`. Lists resolve `data-item` with `customElements.get`, so every row
class must be defined during startup, before the first render that uses it.

## Development

```bash
cd services/desktop/packages/core
vp test             # linkedom-backed runtime tests and the counter walkthrough
vp run typecheck    # source + tests + fixture type gates
vp run types:build  # regenerate test/fixtures/counter/templates.d.ts
```

Tests import from `vite-plus/test` and use `vp`; do not install Vitest, Oxlint
or Oxfmt directly. The counter fixture's template types come from the content
mapper through the Vite plugin, and `templates.d.ts` exists only for tools that
do not run content mappers (lint, editors).
