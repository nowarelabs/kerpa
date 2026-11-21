#!/usr/bin/env bash
# Refresh the shared `fetchVpDeps` store hash in nix/overlays/workspace.nix.
#
# `fetchVpDeps` wraps nixpkgs' `fetchPnpmDeps`, a fixed-output derivation, so its
# `hash` pins the whole pnpm store: it changes whenever the workspace lockfile or
# any dependency does. Every service installs from that one store, so the hash
# lives once, in the workspace overlay — any service can drive the refresh. Nix
# reports the correct value when the recorded one is wrong, so this script forces
# a mismatch, reads the real hash out of the error, and writes it back — the
# workflow vp.nix documents as "Updating the hash".
#
# Driven by `nix-update <service> --flake --use-update-script` (which sets
# UPDATE_NIX_PNAME and runs from the repository root), or by hand:
#
#   nix/update-vp-deps.sh desktop

set -euo pipefail

# The service only decides which attribute to build; every one of them depends
# on the same store, so the hash written below is the same for all of them.
service="${UPDATE_NIX_PNAME:-${1:-}}"
if [ -z "$service" ]; then
  echo "usage: update-vp-deps.sh <service>" >&2
  echo "   or: nix-update <service> --flake --use-update-script" >&2
  exit 2
fi

file="nix/overlays/workspace.nix"
if [ ! -f "$file" ]; then
  echo "update-vp-deps: no overlay at $file — run from the repository root" >&2
  exit 1
fi

# Rewrite the single `hash = "sha256-…";` in the overlay. Truncating the file in
# place (`>`) rather than renaming a temp over it keeps the edit to one write and
# leaves no `.bak` behind for a file manager to collect.
set_hash() {
  local value="$1" updated
  updated="$(sed -E "s|hash = \"sha256-[^\"]*\";|hash = \"$value\";|" "$file")"
  printf '%s\n' "$updated" > "$file"
}

# Park the hash on a placeholder so the next build is guaranteed to mismatch.
set_hash "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="

set +e
output="$(nix build ".#$service" --no-link 2>&1)"
set -e

got="$(printf '%s\n' "$output" | sed -n 's/^[[:space:]]*got:[[:space:]]*//p' | head -n1)"
if [ -z "$got" ]; then
  printf '%s\n' "$output" >&2
  echo "update-vp-deps: $service reported no hash — the build failed for another reason" >&2
  exit 1
fi

set_hash "$got"

echo "workspace: fetchVpDeps hash -> $got"
