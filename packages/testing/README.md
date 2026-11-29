# `@kerpa/testing`

DOM test harness and structural invariant checks for Kerpa applications.

## Testing custom elements (`DomHarness`)

`DomHarness` installs `linkedom` browser globals so `@kerpa/core` elements can
be registered, mounted, flushed, and torn down without a real browser. Install
the globals before importing an element module that calls `BaseElement.define()`:

```ts
import { afterAll, afterEach, describe, expect, it } from "vite-plus/test";
import { DomHarness } from "@kerpa/testing";

const harness = new DomHarness().install();
const { KerpaCounter } = await import("./kerpa-counter.element.js");

afterEach(() => harness.container.replaceChildren());
afterAll(() => harness.dispose());

describe("kerpa-counter", () => {
  it("increments when clicked", async () => {
    const mounted = harness.mount("kerpa-counter", { count: 0 });
    await mounted.flush();

    mounted.element.querySelector("button")?.click();
    await mounted.flush();

    expect(mounted.element.textContent).toContain("Count: 1");
    mounted.unmount();
  });
});
```

Run package tests with `vp test` or `pnpm test`.

## Project invariants (`kerpa verify` & `kerpa check`)

`kerpa verify` (and `kerpa check`) runs the built-in invariant suite plus any
custom invariants declared in `kerpa.config.ts`:

- `TemplateGraphCheck` — validates `.template.html` files (`1001`–`1014`), ensures every referenced template exists, flags orphan templates, and catches inverted enabled-boolean bindings (e.g. `canPay:prop:disabled`).
- `NoInnerHtmlCheck` — rejects `.innerHTML =` and `.outerHTML =` assignments in source files.
- `FreshnessCheck` — verifies template declarations, generated schema files, the generated shell worker, and `workerd.capnp` match their generators.
- `BindingCheck` — verifies `workerd.capnp` modules and bindings match `kerpa.config.ts` and the worker `Env` interface.
- `CellExportCheck` — verifies cell classes are exported from their barrel, declared as Durable Object namespaces, bound in `workerd.capnp`, and re-exported by the worker entry.

`TemplateGraphCheck` and `FreshnessCheck` report “no templates to check” when a
project has no template directory, so the suite is safe to run in a repository
root. A `client.templatesDir` that is configured but missing fails instead of
passing silently.

### Declaring custom invariants

An invariant reads the project and returns findings; it does not write files.
For example, this check rejects a legacy global store:

```ts
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { defineConfig } from "@kerpa/cli";
import type { Invariant } from "@kerpa/testing";

const noGlobalStore: Invariant = {
  name: "no-global-store",
  run({ root }) {
    const file = join(root, "src/store.ts");
    if (!existsSync(file)) {
      return { name: this.name, ok: true, summary: "No legacy store", findings: [] };
    }

    const findings = readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line, index) =>
        line.includes("window.__store")
          ? [{ file: "src/store.ts", line: index + 1, message: "Do not use window.__store." }]
          : [],
      );

    return {
      name: this.name,
      ok: findings.length === 0,
      summary: findings.length === 0 ? "Clean" : `${findings.length} legacy store references`,
      findings,
    };
  },
};

export default defineConfig({
  verify: {
    allowOrphans: ["app-shell"],
    allowInnerHtml: ["src/lib/trusted-svg.ts"],
    invariants: [noGlobalStore],
  },
});
```
