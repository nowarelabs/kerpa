{ vp }:
final: prev:
let
  inherit (prev) lib;
  nodejs = prev.nodejs_24;

  # The workspace source and the one pnpm store every service installs from;
  # both are pinned in ./workspace.nix.
  inherit (prev.kerpa.workspace) src vpDeps;

  tv = vp.lib.buildVpProject {
    pname = "tv";
    version = "0.1.0";
    pkgs = prev;
    inherit src vpDeps;
    node = nodejs;
    # Lifecycle scripts are skipped during install, so the two packages the CLI
    # needs at runtime are built here, in order, before the service itself.
    buildScript = ''
      pnpm --filter @kerpa/typedoc run build:kerpa
      pnpm --filter @kerpa/cli run build
      pnpm --filter tv run build
    '';
    nativeBuildInputs = [
      prev.makeWrapper
      prev.cacert
    ];

    env = {
      SSL_CERT_FILE = "${prev.cacert}/etc/ssl/certs/ca-bundle.crt";
      NIX_SSL_CERT_FILE = "${prev.cacert}/etc/ssl/certs/ca-bundle.crt";
      meta = {
        description = "tv running on workerd";
        mainProgram = "tv";
        platforms = lib.platforms.unix;
      };
    };

    installPhase = ''
      runHook preInstall
      service=$out/libexec/tv

      mkdir -p $service/bin $service/build $out/bin
      cp services/tv/bin/tv $service/bin/tv
      cp services/tv/workerd.capnp $service/workerd.capnp
      cp services/tv/build/server.js services/tv/build/client.js services/tv/build/tailwind.css services/tv/build/index.html $service/build/
      chmod +x $service/bin/tv

      makeWrapper $service/bin/tv $out/bin/tv \
        --prefix PATH : ${lib.makeBinPath [ final.workerd ]}
      runHook postInstall
    '';
  };
in
{
  # `nix-update tv --flake --use-update-script` refreshes the shared
  # `fetchVpDeps` hash in `./workspace.nix`, via `../update-vp-deps.sh`.
  #
  # `src` and `version` are named again here on purpose. `buildVpProject` defines
  # them inside vp.nix, so their `unsafeGetAttrPos` points into that flake's store
  # path and `nix-update` refuses it — it can only report positions it is able to
  # edit. Naming them in this overlay makes this file their owner.
  kerpa = (prev.kerpa or { }) // {
    tv = tv.overrideAttrs (old: {
      inherit (old) src version;
      passthru = (old.passthru or { }) // { updateScript = ../update-vp-deps.sh; };
    });
  };
}
