# Desktop

This is the desktop app for Kerpa. It is a desktop application that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#desktop
```

The shell is served on <http://localhost:3005>. `nix run .#desktop` uses the Nix
build; inside the devshell, `desktop` builds from the checkout and serves it.
