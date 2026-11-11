# Backend

This is the backend for Kerpa. It is a backend for a desktop application that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#backend
```

The shell is served on <http://localhost:3002>. `nix run .#backend` uses the Nix
build; inside the devshell, `backend` builds from the checkout and serves it.

## API documentation

The shared API contract lives in `src/shared/types.ts`. Generate and serve the
typedoc reference with:

```bash
vp run docs
```

The docs are served on <http://localhost:4002>. Use `vp run docs:build`
to generate without starting the server, or `vp run docs:watch` while editing
types.
