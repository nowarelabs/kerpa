# Cloud

This is the cloud service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#cloud
```

The shell is served on <http://localhost:3006>. `nix run .#cloud` uses the Nix
build; inside the devshell, `cloud` builds from the checkout and serves it.
