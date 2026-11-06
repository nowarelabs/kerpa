# Admin

This is the admin app for Kerpa. It is a application that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#admin
```

The shell is served on <http://localhost:3000>. `nix run .#admin` uses the Nix
build; inside the devshell, `admin` builds from the checkout and serves it.
