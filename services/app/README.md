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

The shared API contract lives in `src/shared/types.ts`. Generate and serve the
typedoc reference with:

```bash
vp run docs
```

The docs are served on <http://localhost:4001>. Use `vp run docs:build`
to generate without starting the server, or `vp run docs:watch` while editing
types.
