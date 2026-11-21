{ src, vp }:
final: prev:
let
  inherit (prev) lib;

  # The workspace, not a service: `packages/` holds the packages the services
  # build with, and the lockfile that pins them lives at the root.
  workspaceSrc = lib.cleanSourceWith {
    src = /. + builtins.unsafeDiscardStringContext (src + "");
    filter = path: _type: !(builtins.elem (baseNameOf path) [
      "node_modules"
      "build"
      "docs"
      ".git"
      ".direnv"
      ".screenshots"
      "result"
    ]);
  };
in
{
  # Applied ahead of the service overlays, which read `prev.kerpa.workspace`.
  #
  # Every service builds from this one source and installs from the one pnpm
  # store it produces, so both are pinned here rather than once per service: one
  # copy on disk, one fetch, one hash for `../update-vp-deps.sh` to refresh.
  kerpa = (prev.kerpa or { }) // {
    workspace = {
      src = workspaceSrc;
      vpDeps = vp.lib.fetchVpDeps {
        pname = "kerpa-workspace";
        pkgs = prev;
        src = workspaceSrc;
        # Refresh via `nix-update <service> --flake --use-update-script` when the
        # workspace lockfile changes.
        hash = "sha256-Adm8Q9N0hwOOzyeJtfznTvBGtE66j3PGfpGUavAUnPA=";
      };
    };
  };
}
