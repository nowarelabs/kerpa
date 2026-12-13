To publish your `@kerpa/*` packages so external projects can install them via `pnpm add @kerpa/backend` or `npm install @kerpa/backend`, you need to publish each package under `packages/` individually to a registry (like npm, GitHub Packages, or a private Verdaccio registry) using **`pnpm publish`**.

Critically, you **must** use `pnpm publish` (not `npm publish`), because `pnpm publish` automatically rewrites your `"workspace:*"` and `"catalog:"` protocols into real semver version numbers in the published tarball without modifying your local `package.json` files.

---

### 1. Prepare Each Publishable Package (`packages/*`)

You cannot publish an entire workspace as a single monolithic package unless you create a meta-package that re-exports them, or publish each folder under `packages/` (`@kerpa/core`, `@kerpa/backend`, `@kerpa/client`, etc.).

For every package in `packages/*` that you want to publish (and make sure internal apps in `services/*` have `"private": true` so they don't get published accidentally), verify its `package.json` has:

1. **Public Access for Scoped Packages:**
By default, npm treats `@kerpa/*` scoped packages as private (which requires a paid npm org). For public packages, add `publishConfig`:
```json
{
  "name": "@kerpa/backend",
  "version": "0.1.0",
  "type": "module",
  "publishConfig": {
    "access": "public"
  },
  "files": [
    "dist",
    "README.md"
  ],
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    }
  }
}

```


(Note: For `@kerpa/cli`, `@kerpa/content-mapper`, and `@kerpa/sql-mapper`, also include `"bin"` in `"files"`.)


2. **Check Your `dist/` Imports (Important Gotcha):**
In your tree, `packages/*/dist/` contains compiled `.js` and `.d.ts` files (presumably emitted by `tsc -p tsconfig.build.json`). Ensure:


* Every package that is imported by another package (e.g., `@kerpa/schema`, `@kerpa/core`, `@kerpa/rpc`) is also published, because `pnpm publish` will rewrite `"@kerpa/schema": "workspace:*"` to `"@kerpa/schema": "^0.1.0"`. If `@kerpa/schema` isn't on the registry, `npm install @kerpa/backend` will fail with a 404.
* Keep `@kerpa/typedoc` marked `"private": true` unless you intentionally want to publish your fork of `typedoc`.





---

### 2. Build in Topological Order

Because packages depend on each other (e.g., `schema` → `backend`, `core` → `rpc` → `client`), build all packages in dependency order before publishing:

```bash
pnpm --filter "./packages/*" --workspace-concurrency=1 run build

```

(Replace `build` with whatever script compiles `tsconfig.build.json` in your `packages/*/package.json`.)

---

### 3. Authenticate and Publish

1. **Log in to npm** (or configure `~/.npmrc` for a private registry):
```bash
pnpm login

```


2. **Dry-run first** to inspect the exact tarballs and rewritten `package.json` files:
```bash
pnpm -r --filter "./packages/*" publish --dry-run

```


3. **Publish all public packages in the workspace:**
```bash
pnpm -r --filter "./packages/*" publish --access public

```


* `pnpm -r` traverses your dependency graph in topological order (`@kerpa/core` and `@kerpa/schema` publish first, followed by packages that depend on them).


* Any package with `"private": true` is automatically skipped.
* `"workspace:*"` and `"catalog:"` entries in `dependencies` are automatically replaced with the resolved versions in the published artifact.



---

### 4. Versioning & Release Workflow (Recommended)

Once you publish more than once, manually bumping versions across ~13 interdependent `@kerpa/*` packages gets error-prone. Install **Changesets** at the workspace root to automate version bumps and changelogs:

```bash
pnpm add -Dw @changesets/cli
pnpm changeset init

```

Your release cycle then becomes:

1. `pnpm changeset` — select modified packages and bump type (`patch`/`minor`/`major`).
2. `pnpm changeset version` — updates versions across `packages/*` and internal dependency ranges.
3. `pnpm --filter "./packages/*" run build` — compiles `dist/`.


4. `pnpm changeset publish` — runs `pnpm publish` across all bumped packages cleanly.

---

### Alternative: Publishing a Single Umbrella Package (`kerpa` or `@kerpa/sdk`)

If you don't want consumers to install 6 separate `@kerpa/*` packages, create one meta-package (e.g. `packages/kerpa`) whose `package.json` lists `"@kerpa/backend": "workspace:*"`, `"@kerpa/client": "workspace:*"`, etc., and re-exports them (e.g., `@kerpa/sdk/backend`, `@kerpa/sdk/client` via `exports` subpaths). You still must publish the underlying `@kerpa/*` packages unless you bundle them into `packages/kerpa/dist` with `tsup` or `rolldown` and move `@kerpa/*` to `devDependencies`.
