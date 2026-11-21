# Backend

This is the backend service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#backend
```

The shell is served on <http://localhost:3004>. `nix run .#backend` uses the Nix
build; inside the devshell, `backend` builds from the checkout and serves it.

## API documentation

The shared API contract lives in `src/shared/types.ts`. The vendored
`@kerpa/typedoc` fork (`packages/typedoc`, in the workspace root alongside
`services/`) generates the reference into `build/docs`:

```bash
kerpa docs
```

The docs are served by the backend worker itself at
<http://localhost:3004/docs/> — there is no separate docs server or port. The
whole generated site is inlined into the worker bundle at build time (see
`src/server/docs.ts`), so run the full build after changing types:

```bash
kerpa build
```

Because the docs are part of the worker bundle, `workerd compile` bakes them
into the resulting self-contained binary as well.
