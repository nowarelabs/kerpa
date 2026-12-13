# Watch

This is the watch service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#watch
```

The shell is served on <http://localhost:3016>. `nix run .#watch` uses the Nix
build; inside the devshell, `watch` builds from the checkout and serves it.
