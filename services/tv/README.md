# Tv

This is the tv service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#tv
```

The shell is served on <http://localhost:3015>. `nix run .#tv` uses the Nix
build; inside the devshell, `tv` builds from the checkout and serves it.
