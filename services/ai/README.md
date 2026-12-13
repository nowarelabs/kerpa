# Ai

This is the ai service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#ai
```

The shell is served on <http://localhost:3001>. `nix run .#ai` uses the Nix
build; inside the devshell, `ai` builds from the checkout and serves it.
