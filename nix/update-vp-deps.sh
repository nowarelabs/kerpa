#!/usr/bin/env bash
# Refresh the `fetchVpDeps` store hash for one service overlay.
#
# `fetchVpDeps` wraps nixpkgs' `fetchPnpmDeps`, a fixed-output derivation, so its
# `hash` pins the whole pnpm store: it changes whenever the workspace lockfile or
# any dependency does. Nix reports the correct value when the recorded one is
# wrong, so this script forces a mismatch, reads the real hash out of the error,
# and writes it back — the workflow vp.nix documents as "Updating the hash".
#
# Driven by `nix-update <service> --flake --use-update-script` (which sets
# UPDATE_NIX_PNAME and runs from the repository root), or by hand:
#
#   nix/update-vp-deps.sh desktop

set -euo pipefail

name="${UPDATE_NIX_PNAME:-${1:-}}"
if [ -z "$name" ]; then
  echo "usage: update-vp-deps.sh <service>" >&2
  echo "   or: nix-update <service> --flake --use-update-script" >&2
  exit 2
fi

file="nix/overlays/$name.nix"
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
output="$(nix build ".#$name" --no-link 2>&1)"
set -e

got="$(printf '%s\n' "$output" | sed -n 's/^[[:space:]]*got:[[:space:]]*//p' | head -n1)"
if [ -z "$got" ]; then
  printf '%s\n' "$output" >&2
  echo "update-vp-deps: $name reported no hash — the build failed for another reason" >&2
  exit 1
fi

set_hash "$got"

echo "$name: fetchVpDeps hash -> $got"
