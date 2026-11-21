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
    # Must be regenerated from the run that fails on the current lockfile.
    hash = "sha256-LU8xWBuLzDhMsLbBZhNJtxq8v4SDRgxS2GCp++zseVI=";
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
  kerpa = (prev.kerpa or { }) // { inherit desktop; };
}
