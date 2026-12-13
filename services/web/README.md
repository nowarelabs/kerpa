# Web

This is the web service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#web
```

The shell is served on <http://localhost:3017>. `nix run .#web` uses the Nix
build; inside the devshell, `web` builds from the checkout and serves it.
