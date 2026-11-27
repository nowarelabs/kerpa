# `@kerpa/desktop`

Tauri v2 desktop preset, macOS SDK locator, and packaging runner for Kerpa
applications.

## Configuration (`kerpa.config.ts`)

Declare a `desktop` block in `kerpa.config.ts`:

```ts
import { defineConfig } from "@kerpa/cli";

export default defineConfig({
  desktop: {
    productName: "Acme App",
    identifier: "dev.acme.app",
    devUrl: "http://127.0.0.1:3000",
    width: 1280,
    height: 800,
  },
});
```

## CLI commands

- `kerpa desktop init` — scaffolds `src-tauri/tauri.conf.json`, `Cargo.toml`, `build.rs`, `src/main.rs`, and fallback `dist/index.html`.
- `kerpa desktop dev` — resolves macOS SDK paths (handling Nix `libiconv.tbd` environments) and runs `cargo tauri dev`.
- `kerpa desktop build` — packages the desktop application via `cargo tauri build` (`--target`, `--bundles`, `--debug`).

## Programmatic API

```ts
import { DesktopRunner } from "@kerpa/desktop";

const runner = new DesktopRunner(process.cwd(), {
  productName: "Acme App",
  identifier: "dev.acme.app",
});

runner.init();
await runner.dev();
await runner.package({ bundles: "dmg" });
```
