{ vp }:
final: prev:
let
  inherit (prev) lib;
  nodejs = prev.nodejs_24;

  # The workspace source and the one pnpm store every service installs from;
  # both are pinned in ./workspace.nix.
  inherit (prev.kerpa.workspace) src vpDeps;

  iot = vp.lib.buildVpProject {
    pname = "iot";
    version = "0.1.0";
    pkgs = prev;
    inherit src vpDeps;
    node = nodejs;
    # Lifecycle scripts are skipped during install, so the two packages the CLI
    # needs at runtime are built here, in order, before the service itself.
    buildScript = ''
      pnpm --filter @kerpa/typedoc run build:kerpa
      pnpm --filter @kerpa/cli run build
      pnpm --filter iot run build
    '';
    nativeBuildInputs = [
      prev.makeWrapper
      prev.cacert
    ];

    env = {
      SSL_CERT_FILE = "${prev.cacert}/etc/ssl/certs/ca-bundle.crt";
      NIX_SSL_CERT_FILE = "${prev.cacert}/etc/ssl/certs/ca-bundle.crt";
      meta = {
        description = "iot running on workerd";
        mainProgram = "iot";
        platforms = lib.platforms.unix;
      };
    };

    installPhase = ''
      runHook preInstall
      service=$out/libexec/iot

      mkdir -p $service/bin $service/build $out/bin
      cp services/iot/bin/iot $service/bin/iot
      cp services/iot/workerd.capnp $service/workerd.capnp
      cp services/iot/build/server.js services/iot/build/client.js services/iot/build/tailwind.css services/iot/build/index.html $service/build/
      chmod +x $service/bin/iot

      makeWrapper $service/bin/iot $out/bin/iot \
        --prefix PATH : ${lib.makeBinPath [ final.workerd ]}
      runHook postInstall
    '';
  };
in
{
  # `nix-update iot --flake --use-update-script` refreshes the shared
  # `fetchVpDeps` hash in `./workspace.nix`, via `../update-vp-deps.sh`.
  #
  # `src` and `version` are named again here on purpose. `buildVpProject` defines
  # them inside vp.nix, so their `unsafeGetAttrPos` points into that flake's store
  # path and `nix-update` refuses it — it can only report positions it is able to
  # edit. Naming them in this overlay makes this file their owner.
  kerpa = (prev.kerpa or { }) // {
    iot = iot.overrideAttrs (old: {
      inherit (old) src version;
      passthru = (old.passthru or { }) // { updateScript = ../update-vp-deps.sh; };
    });
  };
}
