# Db

This is the db service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#db
```

The shell is served on <http://localhost:3007>. `nix run .#db` uses the Nix
build; inside the devshell, `db` builds from the checkout and serves it.
