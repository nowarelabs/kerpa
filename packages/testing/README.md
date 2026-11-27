# `@kerpa/testing`

DOM test harness and structural invariant checks for Kerpa applications.

## Testing custom elements (`DomHarness`)

`DomHarness` installs `linkedom` browser globals on demand so `@kerpa/core`
elements can be registered, mounted, flushed, and torn down in unit tests
without a real browser:

```ts
import { afterEach, describe, expect, it } from "vite-plus/test";
import { DomHarness } from "@kerpa/testing";

const harness = new DomHarness();

afterEach(() => {
  harness.dispose();
});

describe("my-counter", () => {
  it("increments when clicked", async () => {
    const mounted = harness.mount("my-counter", { count: 0 });
    await mounted.flush();

    mounted.element.querySelector("button")?.click();
    await mounted.flush();

    expect(mounted.element.textContent).toContain("1");
    mounted.unmount();
  });
});
```

## Project invariants (`kerpa verify` & `kerpa check`)

`kerpa verify` (and `kerpa check`) runs the built-in invariant suite plus any
custom invariants declared in `kerpa.config.ts`:

- `TemplateGraphCheck` — validates `.template.html` files (`1001`–`1014`), ensures every referenced template exists, flags orphan templates, and catches inverted enabled-boolean bindings (e.g. `canPay:prop:disabled`).
- `NoInnerHtmlCheck` — rejects `.innerHTML =` and `.outerHTML =` assignments in source files.
- `FreshnessCheck` — verifies `src/types/templates.d.ts` and generated shell files match what the generators produce today.
- `BindingCheck` — verifies `workerd.capnp` modules and bindings match `kerpa.config.ts` and the worker `Env` interface.

### Declaring custom invariants

```ts
import { defineConfig } from "@kerpa/cli";
import type { Invariant } from "@kerpa/testing";

const noDirectStoreImport: Invariant = {
  name: "no-global-store",
  run(context) {
    // Return { name, ok, summary, findings }
    return { name: "no-global-store", ok: true, summary: "Clean", findings: [] };
  },
};

export default defineConfig({
  verify: {
    allowOrphans: ["app-shell"],
    allowInnerHtml: ["src/lib/trusted-svg.ts"],
    invariants: [noDirectStoreImport],
  },
});
```
