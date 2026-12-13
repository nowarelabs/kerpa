# Analytics

This is the analytics service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#analytics
```

The shell is served on <http://localhost:3002>. `nix run .#analytics` uses the Nix
build; inside the devshell, `analytics` builds from the checkout and serves it.
