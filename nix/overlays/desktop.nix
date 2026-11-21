{ src, vp }:
final: prev:
let
  inherit (prev) lib;
  nodejs = prev.nodejs_24;

  # The workspace, not the service: `packages/` holds the four packages this
  # service builds with, and the lockfile that pins them lives at the root.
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

  vpDeps = vp.lib.fetchVpDeps {
    pname = "desktop";
    pkgs = prev;
    src = workspaceSrc;
    # Refresh via `nix-update desktop --flake --use-update-script` when the
    # workspace lockfile changes.
    hash = "sha256-Adm8Q9N0hwOOzyeJtfznTvBGtE66j3PGfpGUavAUnPA=";
  };

  desktop = vp.lib.buildVpProject {
    pname = "desktop";
    version = "0.1.0";
    pkgs = prev;
    src = workspaceSrc;
    inherit vpDeps;
    node = nodejs;
    # Lifecycle scripts are skipped during install, so the two packages the CLI
    # needs at runtime are built here, in order, before the service itself.
    buildScript = ''
      pnpm --filter @kerpa/typedoc run build:kerpa
      pnpm --filter @kerpa/cli run build
      pnpm --filter desktop run build
    '';
    nativeBuildInputs = [
      prev.makeWrapper
      prev.cacert
    ];

    env = {
      SSL_CERT_FILE = "${prev.cacert}/etc/ssl/certs/ca-bundle.crt";
      NIX_SSL_CERT_FILE = "${prev.cacert}/etc/ssl/certs/ca-bundle.crt";
      meta = {
        description = "desktop running on workerd";
        mainProgram = "desktop";
        platforms = lib.platforms.unix;
      };
    };

    installPhase = ''
      runHook preInstall
      service=$out/libexec/desktop

      mkdir -p $service/bin $service/build $out/bin
      cp services/desktop/bin/desktop $service/bin/desktop
      cp services/desktop/workerd.capnp $service/workerd.capnp
      cp services/desktop/build/server.js services/desktop/build/client.js services/desktop/build/tailwind.css services/desktop/build/index.html $service/build/
      chmod +x $service/bin/desktop

      makeWrapper $service/bin/desktop $out/bin/desktop \
        --prefix PATH : ${lib.makeBinPath [ final.workerd ]}
      runHook postInstall
    '';
  };
in
{
  # `nix-update desktop --flake --use-update-script` refreshes the fixed-output
  # `fetchVpDeps` hash through the shared script, instead of editing it by hand.
  #
  # `src` and `version` are named again here on purpose. `buildVpProject` defines
  # them inside vp.nix, so their `unsafeGetAttrPos` points into that flake's store
  # path and `nix-update` refuses it — it can only report positions it is able to
  # edit. Naming them in this overlay makes this file their owner, so the version
  # and hash below are the lines nix-update resolves to.
  kerpa = (prev.kerpa or { }) // {
    desktop = desktop.overrideAttrs (old: {
      inherit (old) src version;
      passthru = (old.passthru or { }) // { updateScript = ../update-vp-deps.sh; };
    });
  };
}
