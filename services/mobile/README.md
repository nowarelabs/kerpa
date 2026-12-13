# Mobile

This is the mobile service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#mobile
```

The shell is served on <http://localhost:3014>. `nix run .#mobile` uses the Nix
build; inside the devshell, `mobile` builds from the checkout and serves it.
