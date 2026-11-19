# @kerpa/content-mapper

A [TypeScript content mapper](https://github.com/microsoft/typescript-go/tree/main/internal/contentmapper)
and Vite plugin for Kerpa's `.template.html` files.

One file, one `<template>`, one source of truth: the HTML defines the markup,
the type contract and the module that both the compiler and the bundler see.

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

A template file contains exactly one `<template id="...">`:

```html
<!-- user-card.template.html -->
<template id="user-card">
  <article class="card">
    <h3 data-slot="name"></h3>
    <p data-slot="role"></p>
  </article>
</template>
```

- `id` names the custom element and drives the data type name:
  `user-card` → `UserCardData`.
- `data-slot="field"` marks a node whose text is filled from the data object.
  It becomes a `string` field.
- `data-slot="field:number"` and `data-slot="field:boolean"` narrow the type.
- `data-ref` is a DOM lookup convention. Today it does not affect the type;
  generated `*Refs` interfaces are planned — see
  [`next-steps.md`](./next-steps.md).

The mapper turns that file into a module with both the runtime default export
and the generated contract:

```ts
import template, { type UserCardData } from "./user-card.template.html";
//      ^? HTMLTemplateElement & { readonly id: "user-card" }
//                    ^? { name: string; role: string }
```

The class then composes with the type instead of redeclaring it:

```ts
export class UserCardTemplate extends BaseTemplate<UserCardData> {
  render(data) {
    // data.name, data.role
  }
}
```

## Diagnostics

| Code | Problem                                          |
| ---- | ------------------------------------------------ |
| 1001 | The file has no `<template>` element.            |
| 1002 | The file has more than one `<template>` element. |
| 1003 | The `<template>` element has no `id`.            |
| 1004 | A `data-slot` value is not a valid field name.   |
| 1005 | A `data-slot` type is not string/number/boolean. |
| 1006 | The same `data-slot` name appears twice.         |

The virtual module is fully synthesized, so no position mappings are returned.

> The target diagnostics use the developer doc's numbering, where `1004` is a
> duplicate slot and `1006` is a duplicate template id. The table above describes
> the current implementation; see [`next-steps.md`](./next-steps.md) for the
> renumbering and the mapper-local `1010`–`1014` rules.

### Tools that do not run content mappers

The lint type checker and editors without the native-preview extension do not
execute content mappers. Generate ambient declarations from the same template
model so those tools see identical types:

```bash
vp run types:build
```

That writes `src/types/templates.d.ts`. The desktop `typecheck` script runs it
before `tsc`, so the declarations cannot drift.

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
  `buildStart`, failing the run on `1004`–`1008` and `1010`–`1014`
  diagnostics;
- appends each template to its page — `data-page`, the nearest ancestor
  `index.html`, or the `page` fallback;
- re-indents injected markup to the page's sibling indentation, so output stays
  formatted regardless of where the template lives on disk;
- writes the processed pages into the build output (`emitHtml: false` opts out);
- uses the discovered pages as Rollup inputs for non-library builds.

Validation lives in Vite. There is no `kerpa check` binary or npm wrapper:
`vp dev` and `vp build` are the entry points.

Templates are discovered from disk, so `vite.config.ts` never imports the
application's template modules. Loading the config cannot parse HTML as
JavaScript.

## Structure

| File          | Responsibility                                         |
| ------------- | ------------------------------------------------------ |
| `template.js` | One file: parse, diagnose, generate modules, format.   |
| `pages.js`    | Discovery: walk templates once and group them by page. |
| `mapper.js`   | Transport: JSON-RPC framing and request dispatch.      |
| `plugin.js`   | Vite adapter, `kerpa check`, and insertion into pages. |

`BaseMapper` owns the protocol; `TemplateMapper` only transforms a file.
`BasePlugin` owns the Vite hook wiring; `TemplatePlugin` composes `Pages` and
`Template`. Subclasses implement `on*` methods, never the lifecycle.

## Status and roadmap

This package implements the build-time piece of the framework described in the
[Kerpa Framework developer documentation](../../kerpa_framework_developer_documentation.md).

Today it generates `*Data`, validates template structure, and injects
well-indented markup. The target adds `*Refs` with tag→DOM-interface typing,
`data-each`/`data-item`/`data-key` contracts, the developer doc's `1004`–`1009`
diagnostics plus mapper-local `1010`–`1014`, and the `kerpa check` validation
pass inside the Vite plugin.

The ordered plan, including the base-class prerequisites and the Mocho corpus
migration, lives in [`next-steps.md`](./next-steps.md). Keep the two documents
in sync: the developer doc is normative, and `next-steps.md` is the
implementation path.

Run the package tests with:

```bash
node --test
```
