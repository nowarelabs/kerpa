# Cloud

This is the cloud for Kerpa. It is a cloud for a desktop application that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#cloud
```

The shell is served on <http://localhost:3003>. `nix run .#cloud` uses the Nix
build; inside the devshell, `cloud` builds from the checkout and serves it.

## API documentation

The shared API contract lives in `src/shared/types.ts`. Generate and serve the
typedoc reference with:

```bash
vp run docs
```

The docs are served on <http://localhost:4003>. Use `vp run docs:build`
to generate without starting the server, or `vp run docs:watch` while editing
types.
