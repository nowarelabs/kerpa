# `@kerpa/desktop`

Tauri v2 desktop preset, macOS SDK locator, and packaging runner for Kerpa apps.

## Prerequisites

Install Rust and the Tauri v2 prerequisites for your platform. On macOS the
runner also locates a full macOS SDK when `xcrun` fails or a Nix clang SDK is
missing `libiconv.tbd`.

## Configuration (`kerpa.config.ts`)

```ts
import { defineConfig } from "@kerpa/cli";

export default defineConfig({
  client: { outDir: "dist" },
  desktop: {
    productName: "Acme App",
    identifier: "dev.acme.app",
    devUrl: "http://127.0.0.1:3000",
    frontendDist: "../dist",
    width: 1280,
    height: 800,
  },
});
```

`build.devUrl` is used by Tauri in development. The main window has no `url`
unless `desktop.windowUrl` is explicitly set, so packaged apps load
`frontendDist` instead of pointing back at the development server.

Kerpa's default client output is `build/`, while Tauri's default
`frontendDist` is `../dist`. Set `client.outDir: "dist"` as above or set
`desktop.frontendDist: "../build"`.

## CLI workflow

```bash
kerpa desktop init
kerpa desktop dev
kerpa desktop build --bundles dmg
```

1. Run `kerpa build` to produce the web assets.
2. Run `kerpa desktop init` once to scaffold `src-tauri/` and the fallback page.
3. Run `kerpa dev` in one terminal, then `kerpa desktop dev` in another.
4. Run `kerpa desktop build` (optionally with `--target` or `--debug`) to package
   the application.

`kerpa desktop dev` does not start your web server. Supply `serveCommand` to
`DesktopRunner.dev()` when you want the runner to start and health-check one.
Scaffolding refuses to overwrite existing files unless you pass
`kerpa desktop init --force`.

## Programmatic API

```ts
import { DesktopRunner } from "@kerpa/desktop";

const runner = new DesktopRunner(process.cwd(), {
  productName: "Acme App",
  identifier: "dev.acme.app",
  devUrl: "http://127.0.0.1:3000",
  frontendDist: "../build",
});

runner.init({ force: true });
await runner.dev({
  serveCommand: {
    command: "pnpm",
    args: ["--filter", "web", "dev"],
    cwd: process.cwd(),
  },
  healthUrl: "http://127.0.0.1:3000/healthz",
});
await runner.package({ bundles: "dmg" });
```

Generated paths must stay inside the project root. The runner clears the
companion server if Tauri exits or the readiness check fails.
