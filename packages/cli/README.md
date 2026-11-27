# `@kerpa/cli`

The Kerpa command line. It is the front door for configuring, generating,
verifying, building, and running a Kerpa application or service.

## Setup

Use Node.js 24 or newer and a pnpm workspace. `kerpa dev` and `kerpa start` also
need `workerd` on `PATH`; `kerpa desktop` needs Rust and the Tauri v2
prerequisites for your platform.

Create `kerpa.config.ts` at the project root. Every section is optional, and
`kerpa build`, `kerpa dev`, and `kerpa start` run only the steps your project
declares or provides on disk.

```ts
import { defineConfig } from "@kerpa/cli";

export default defineConfig({
  client: {
    entry: "src/app/client.ts",
    html: "src/index.html",
    templatesDir: "src/app/lib/templates",
    outDir: "build",
  },
  server: { entry: "src/server.ts" },
  css: { input: "src/styles/tailwind.css" },
  shell: {
    port: 3000,
    bindings: [
      {
        name: "BACKEND_URL",
        value: "http://127.0.0.1:5173",
        exposeToClient: true,
      },
    ],
    cells: [{ className: "SyncCell", bindingName: "SYNC_CELL" }],
  },
  dev: {
    services: [
      {
        name: "backend",
        command: "pnpm",
        args: ["--filter", "backend", "dev"],
        port: 5173,
        healthUrl: "http://127.0.0.1:5173/healthz",
        urlEnvVar: "BACKEND_URL",
      },
    ],
    proxy: { "/api": "http://127.0.0.1:5173" },
  },
  verify: { allowOrphans: ["app-shell"] },
});
```

## Build and run

```bash
kerpa build
kerpa dev
kerpa dev --port 4000 --no-build --no-watch
kerpa start
```

- `kerpa build` builds the configured client, HTML pages, docs, server worker,
  and stylesheet. Default outputs are `build/client.js`, `build/index.html`,
  `build/server.js`, `build/tailwind.css`, and `docs/`.
- `kerpa shell` generates the static asset worker and `workerd.capnp`. The
  default worker source is `src/server/index.generated.ts`; change it with
  `shell.out`. Pass `--check` to verify both files without writing.
- `kerpa dev` starts companion services in declaration order, injects their
  URLs, builds, serves with `workerd`, proxies configured prefixes (including
  WebSocket upgrades), and rebuilds/restarts when templates or CSS change.
- `kerpa start` serves the already-built worker and waits for `shell.healthPath`.

The generated shell serves `/`, `/client.js`, `/tailwind.css`, `/config.json`,
and the configured health path. A custom `server.entry` handles every route the
shell does not claim.

## Code generation and database

```bash
kerpa types
kerpa db schema
kerpa generate
kerpa generate table products
kerpa generate usecase checkout
kerpa generate cell cleanup
kerpa db check
kerpa docs
```

- `kerpa types` validates `.template.html` files and writes
  `src/types/templates.d.ts`.
- `kerpa db schema` writes canonical `src/db/schema.json` from migrations or a
  SQLite database. `kerpa db check` compares the committed schema with its
  source.
- `kerpa generate` emits backend services, RPC adapters, the typed client, and
  schema modules. Use `--check` in CI or `--dry-run` to inspect changes.
- `kerpa docs` generates API documentation with `@kerpa/typedoc`.

## Verification and quality

```bash
kerpa verify
kerpa check
kerpa check --no-verify
kerpa fmt
kerpa lint
kerpa typecheck
```

`kerpa verify` runs template-graph checks, the `no-innerHTML` rule, generated
schema/shell freshness, `workerd.capnp` and `Env` binding checks, cell
barrel/export checks, and custom `verify.invariants`. `kerpa check` adds
formatting and linting; pass `--no-verify` when you only want those two checks.

## Desktop shell

```bash
kerpa desktop init
kerpa desktop init --force
kerpa desktop dev
kerpa desktop build --bundles dmg
```

Configure the Tauri shell under `desktop` in `kerpa.config.ts`. Run the web app
with `kerpa dev` before `kerpa desktop dev`, or supply `serveCommand` when using
`DesktopRunner` programmatically. Set `client.outDir: "dist"` or
`desktop.frontendDist: "../build"` so packaged apps load Kerpa's build output.
