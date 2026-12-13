# Infra

This is the infra service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#infra
```

The shell is served on <http://localhost:3011>. `nix run .#infra` uses the Nix
build; inside the devshell, `infra` builds from the checkout and serves it.
