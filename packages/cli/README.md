# `@kerpa/cli`

The Kerpa command line. One front door to configure, generate, verify, build,
and run a Kerpa application or service.

## Configuration (`kerpa.config.ts`)

Create a `kerpa.config.ts` at the root of your service to declare your client,
server, CSS, static shell, companion dev services, and invariants:

```ts
import { defineConfig } from "@kerpa/cli";

export default defineConfig({
  client: {
    entry: "src/app/client.ts",
    html: "src/index.html",
    templatesDir: "src/app/lib/templates",
  },
  css: {
    input: "src/styles/tailwind.css",
    output: "build/tailwind.css",
  },
  shell: {
    port: 3000,
    healthPath: "/healthz",
    bindings: [
      {
        name: "BACKEND_URL",
        type: "text",
        value: "ws://localhost:5173/api",
        exposeToClient: true,
      },
    ],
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
        urlValue: "ws://127.0.0.1:5173/api",
      },
    ],
  },
  verify: {
    allowOrphans: ["app-shell"],
  },
});
```

Every section is optional. `kerpa build`, `kerpa dev`, and `kerpa start` only run
the steps your project declares or provides on disk.

## Commands

### Build & Run

- `kerpa build` — builds configured client, docs, server worker, and Tailwind CSS into `build/`.
- `kerpa shell` — generates the static asset worker and `workerd.capnp` from `kerpa.config.ts` (pass `--check` to verify freshness).
- `kerpa dev` — starts declared companion services, injects their URLs, builds, serves with `workerd`, proxies configured prefixes, and watches `.template.html` and CSS files for incremental rebuilds.
- `kerpa start` — serves the built worker with `workerd` and waits on `healthPath`.

### Codegen & Database

- `kerpa types` — validates all `.template.html` files and writes `src/types/templates.d.ts`.
- `kerpa generate` — emits backend table services, RPC adapters, typed client, and schema module from migrations or SQLite.
- `kerpa db` — inspects, checks, and diffs `schema.json` against migrations and live SQLite databases.
- `kerpa docs` — generates API documentation using `@kerpa/typedoc`.

### Verification & Quality

- `kerpa verify` — runs `@kerpa/testing` invariants: template graph checks, `no-innerHTML`, generated-file freshness, `workerd.capnp` / `Env` binding checks, and project-declared `verify.invariants`.
- `kerpa check` — runs formatting (`oxfmt --check`), linting (`oxlint`), and `kerpa verify`.
- `kerpa fmt` — formats the project with `oxfmt`.
- `kerpa lint` — lints the project with `oxlint`.
- `kerpa typecheck` — generates template declarations and runs `tsc --noEmit --runExternalCode`.
