# @kerpa/content-mapper

A [TypeScript content mapper](https://github.com/microsoft/typescript-go/tree/internal/contentmapper)
and Vite plugin for Kerpa's `.template.html` files.

One file, one `<template>`, one source of truth: the HTML defines the markup,
the type contracts and the module that both the compiler and the bundler see.

## Usage

Register the extension in the service's `tsconfig.json`:

```json
{
  "contentMappers": [
    {
      "package": "@kerpa/content-mapper",
      "extensions": [".template.html"]
    }
  ]
}
```

TypeScript only runs external content mappers with `--runExternalCode`:

```json
{
  "scripts": {
    "typecheck": "tsc --noEmit --runExternalCode -p tsconfig.json"
  }
}
```

## Conventions

A template file contains exactly one `<template id="...">`, and the id matches
the filename:

```html
<!-- user-card.template.html -->
<template id="user-card">
  <article class="card">
    <h3 data-slot="name"></h3>
    <p data-slot="role"></p>
    <button data-ref="select">Select</button>
  </article>
</template>
```

- `id` names the custom element and drives both contract names:
  `user-card` → `UserCardData` / `UserCardRefs`.
- `data-slot="field"` declares text data with a `string` field.
  `data-slot="field:number"` and `data-slot="field:boolean"` narrow the type.
- `data-ref="name"` declares a typed node lookup. The tag decides the DOM
  interface: `<button>` → `HTMLButtonElement`, `<input>` → `HTMLInputElement`,
  `<mocho-cart>` → `HTMLElement`, SVG → `Element`.
- `data-each="items"` declares a keyed collection. `data-item` names the full
  child template id, and `data-key` names the stable key on the child data:

  ```html
  <dl data-each="items" data-item="mocho-stat" data-key="id"></dl>
  ```

  generates `items: MochoStatData[]` with an import of `MochoStatData`.

- `data-bind` is runtime-owned and must name fields declared by `data-slot` or
  `data-each`. A bare field writes text; the suffix selects the operation:
  `qty:show`, `id:attr:data-id`, `amount:prop:value`,
  `soldOut:class:opacity-50`, `cardPct:style:width`, `icon:html`.
  Bindings are comma-separated: `data-bind="name, qty:show"`.

The mapper turns that file into a module with the runtime default export and
both generated contracts:

```ts
import template, { type UserCardData, type UserCardRefs } from "./user-card.template.html";
//      ^? HTMLTemplateElement & { readonly id: "user-card" }
//                    ^? { name: string; role: string }
//                                  ^? { select: HTMLButtonElement }
```

Classes compose with the interfaces instead of redeclaring them:

```ts
export class UserCardTemplate extends BaseTemplate<UserCardData> {
  patch(root: ParentNode, data: UserCardData) {
    root.querySelector('[data-slot="name"]')!.textContent = data.name;
  }
}
```

Custom-element refs stay `HTMLElement`. Reach into a child only through
`BaseElement.refAs(Type, name)`, which checks the constructor at runtime.

## Diagnostics

| Code | Problem                                                        |
| ---- | -------------------------------------------------------------- |
| 1001 | The file has no `<template>` element.                          |
| 1002 | The file has more than one `<template>` element.               |
| 1003 | The `<template>` element has no `id`.                          |
| 1004 | Duplicate `data-slot` / `data-each` field.                     |
| 1005 | A `data-slot` type is not `string`, `number` or `boolean`.     |
| 1006 | Duplicate template id across files.                            |
| 1007 | The filename stem does not equal the template id.              |
| 1008 | Circular `data-each` / `data-item` import.                     |
| 1010 | A `data-slot`, `data-ref` or `data-each` name is invalid.      |
| 1011 | `data-key` is missing, invalid, or absent from the child data. |
| 1012 | Duplicate `data-ref` name.                                     |
| 1013 | A `data-bind` target is absent from `*Data` or malformed.      |
| 1014 | `data-item` is missing or does not resolve to a template.      |

`1009` (undeclared event emission) is deliberately not a content-mapper
diagnostic: it is implemented in `@kerpa/core`, where `BaseElement.define()`
validates `static emits` and `emit()` rejects an undeclared event at startup.
`1001`–`1005`, `1007`, `1010`, `1012` and `1013` are per-file and come from the
content mapper. `1006`, `1008`, `1011` and `1014` need the whole template graph
and come from the `kerpa check` pass.

The virtual module is fully synthesized, so no position mappings are returned;
diagnostics still carry line and column.

### Tools that do not run content mappers

The lint type checker and editors without the native-preview extension do not
execute content mappers. Generate ambient declarations from the same template
model so those tools see identical types:

```bash
kerpa types
# or, when invoking the package tooling directly:
vp run types:build
```

That writes `src/types/templates.d.ts` with the same `*Data` and `*Refs`
interfaces. The desktop `typecheck` script runs it before `tsc`, so the
declarations cannot drift, and generation fails on any diagnostic.

## Vite plugin

```ts
import { htmlTemplates } from "@kerpa/content-mapper/vite";

export default defineConfig({
  plugins: [
    htmlTemplates({
      templatesDir: "src/app/lib/templates",
      page: "src/index.html",
    }),
  ],
});
```

The plugin:

- turns `*.template.html` imports into browser modules exporting the parsed
  `HTMLTemplateElement`;
- runs the `kerpa check` validation pass on `configureServer` (dev) and
  `buildStart` (dev and build), failing the run on any diagnostic;
- re-validates the whole template set when a template or page changes, because
  one edit can change another file's duplicate-id, key or cycle result;
- appends each template to its page — `data-page`, the nearest ancestor
  `index.html`, or the `page` fallback;
- re-indents injected markup to the page's sibling indentation, so output stays
  formatted regardless of where the template lives on disk;
- writes the processed pages into the build output (`emitHtml: false` opts out);
- uses the discovered pages as Rollup inputs for non-library builds.

The Vite plugin runs the same validation used by the CLI. `vp dev` and
`vp build` validate through the plugin; `kerpa types`, `kerpa verify`, and
`kerpa check` expose the validation directly for editor and CI workflows.

Templates are discovered from disk, so `vite.config.ts` never imports the
application's template modules. Loading the config cannot parse HTML as
JavaScript.

## Extracting a single-file corpus

`extract-templates` splits a document that still holds all of its templates into
one file per template plus a page without them:

```bash
node packages/content-mapper/bin/extract-templates.js \
  ../../../mocho/services/pos-app/src/index.html \
  /tmp/mocho-templates
```

Extraction is text-based: only the template ranges are removed, so the page
diff stays readable. Markup inside templates is re-indented but otherwise left
to the parser. Extraction reports structural parse problems only; legacy
`data-bind` targets without `data-slot` declarations are expected until a corpus
is migrated.

## Structure

| File          | Responsibility                                           |
| ------------- | -------------------------------------------------------- |
| `template.js` | One file: parse directives, diagnose, expose the model.  |
| `typing.js`   | Turn the model into `*Data` / `*Refs` TypeScript source. |
| `pages.js`    | Discovery, grouping, the cross-file `check()` pass.      |
| `extract.js`  | Split one document into a page and template files.       |
| `mapper.js`   | Transport: JSON-RPC framing and request dispatch.        |
| `plugin.js`   | Vite adapter, `kerpa check`, and insertion into pages.   |

`BaseMapper` owns the protocol; `TemplateMapper` only transforms a file.
`BasePlugin` owns the Vite hook wiring; `TemplatePlugin` composes `Pages` and
`Template`. Subclasses implement `on*` methods, never the lifecycle.

## Status and roadmap

This package implements the build-time piece of the framework described in the
[Kerpa Framework developer documentation](../../kerpa_framework_developer_documentation.md).

Landed: `*Data` and `*Refs` generation, keyed list contracts, the diagnostics in
the table above, and the `kerpa check` pass inside the Vite plugin.

The runtime now lives in [`@kerpa/core`](../core/README.md): `BaseTemplate`,
`BaseElement`, the layered component chain, typed events, effects/controllers,
keyed list reconciliation, capability handles, commands and the router. The
remaining work is the Mocho corpus migration (phases 3–8). The ordered plan
lives in [`next-steps.md`](./next-steps.md). Keep the two documents in sync: the
developer doc is normative, and `next-steps.md` is the implementation path.

Run the package tests with:

```bash
node --test
```
