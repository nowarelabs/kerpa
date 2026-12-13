# Extensions

This is the extensions service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#extensions
```

The shell is served on <http://localhost:3010>. `nix run .#extensions` uses the Nix
build; inside the devshell, `extensions` builds from the checkout and serves it.
