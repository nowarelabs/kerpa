# Cli

This is the cli service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#cli
```

The shell is served on <http://localhost:3005>. `nix run .#cli` uses the Nix
build; inside the devshell, `cli` builds from the checkout and serves it.
