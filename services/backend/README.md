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
