# Jobs

This is the jobs service for Kerpa. It is a service that is built on top of Cloudflare Workers. It is a work in progress.

## Quick Start

```bash
nix develop
```

```bash
nix run .#jobs
```

The shell is served on <http://localhost:3013>. `nix run .#jobs` uses the Nix
build; inside the devshell, `jobs` builds from the checkout and serves it.
