# Iot

This is the iot service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#iot
```

The shell is served on <http://localhost:3012>. `nix run .#iot` uses the Nix
build; inside the devshell, `iot` builds from the checkout and serves it.
