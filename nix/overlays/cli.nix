{ vp }:
final: prev:
let
  inherit (prev) lib;
  nodejs = prev.nodejs_24;

  # The workspace source and the one pnpm store every service installs from;
  # both are pinned in ./workspace.nix.
  inherit (prev.kerpa.workspace) src vpDeps;

  cli = vp.lib.buildVpProject {
    pname = "cli";
    version = "0.1.0";
    pkgs = prev;
    inherit src vpDeps;
    node = nodejs;
    # Lifecycle scripts are skipped during install, so the two packages the CLI
    # needs at runtime are built here, in order, before the service itself.
    buildScript = ''
      pnpm --filter @kerpa/typedoc run build:kerpa
      pnpm --filter @kerpa/cli run build
      pnpm --filter cli run build
    '';
    nativeBuildInputs = [
      prev.makeWrapper
      prev.cacert
    ];

    env = {
      SSL_CERT_FILE = "${prev.cacert}/etc/ssl/certs/ca-bundle.crt";
      NIX_SSL_CERT_FILE = "${prev.cacert}/etc/ssl/certs/ca-bundle.crt";
      meta = {
        description = "cli running on workerd";
        mainProgram = "cli";
        platforms = lib.platforms.unix;
      };
    };

    installPhase = ''
      runHook preInstall
      service=$out/libexec/cli

      mkdir -p $service/bin $service/build $out/bin
      cp services/cli/bin/cli $service/bin/cli
      cp services/cli/workerd.capnp $service/workerd.capnp
      cp services/cli/build/server.js services/cli/build/client.js services/cli/build/tailwind.css services/cli/build/index.html $service/build/
      chmod +x $service/bin/cli

      makeWrapper $service/bin/cli $out/bin/cli \
        --prefix PATH : ${lib.makeBinPath [ final.workerd ]}
      runHook postInstall
    '';
  };
in
{
  # `nix-update cli --flake --use-update-script` refreshes the shared
  # `fetchVpDeps` hash in `./workspace.nix`, via `../update-vp-deps.sh`.
  #
  # `src` and `version` are named again here on purpose. `buildVpProject` defines
  # them inside vp.nix, so their `unsafeGetAttrPos` points into that flake's store
  # path and `nix-update` refuses it — it can only report positions it is able to
  # edit. Naming them in this overlay makes this file their owner.
  kerpa = (prev.kerpa or { }) // {
    cli = cli.overrideAttrs (old: {
      inherit (old) src version;
      passthru = (old.passthru or { }) // { updateScript = ../update-vp-deps.sh; };
    });
  };
}
