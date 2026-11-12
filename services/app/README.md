# App

This is the web app for Kerpa. It is a web application that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#app
```

The shell is served on <http://localhost:3001>. `nix run .#app` uses the Nix
build; inside the devshell, `app` builds from the checkout and serves it.

## API documentation

The shared API contract lives in `src/shared/types.ts`. TypeDoc generates the
reference into `build/docs`:

```bash
vp run docs:build
```

The docs are served by the app worker itself at
<http://localhost:3001/docs/> — there is no separate docs server or port. The
whole generated site is inlined into the worker bundle at build time (see
`src/server/docs.ts`), so run the full build after changing types:

```bash
vp run build
```

Because the docs are part of the worker bundle, `workerd compile` bakes them
into the resulting self-contained binary as well.
