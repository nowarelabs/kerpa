# Desktop

This is the desktop service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#desktop
```

The shell is served on <http://localhost:3008>. `nix run .#desktop` uses the Nix
build; inside the devshell, `desktop` builds from the checkout and serves it.
