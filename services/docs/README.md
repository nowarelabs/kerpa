# Docs

This is the docs service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#docs
```

The shell is served on <http://localhost:3009>. `nix run .#docs` uses the Nix
build; inside the devshell, `docs` builds from the checkout and serves it.
