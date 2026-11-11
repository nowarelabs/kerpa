{ src, vp }:
final: prev:
let
  inherit (prev) lib;
  nodejs = prev.nodejs_24;

  appSrc = lib.cleanSourceWith {
    src = /. + builtins.unsafeDiscardStringContext (src + "/services/app");
    filter = path: _type: !(builtins.elem (baseNameOf path) [ "node_modules" "build" "docs" ".git" ]);
  };

  vpDeps = vp.lib.fetchVpDeps {
    pname = "app";
    pkgs = prev;
    src = appSrc;
    hash = "sha256-LU8xWBuLzDhMsLbBZhNJtxq8v4SDRgxS2GCp++zseVI=";
  };

  app = vp.lib.buildVpProject {
    pname = "app";
    version = "0.1.0";
    pkgs = prev;
    src = appSrc;
    inherit vpDeps;
    node = nodejs;
    buildScript = "vp run build";
    nativeBuildInputs = [
      prev.makeWrapper
      prev.cacert
    ];

    env = {
      SSL_CERT_FILE = "${prev.cacert}/etc/ssl/certs/ca-bundle.crt";
      NIX_SSL_CERT_FILE = "${prev.cacert}/etc/ssl/certs/ca-bundle.crt";
      meta = {
        description = "app running on workerd";
        mainProgram = "app";
        platforms = lib.platforms.unix;
      };
    };

    installPhase = ''
      runHook preInstall
      service=$out/libexec/app

      mkdir -p $service/bin $service/build $service/src $out/bin
      cp bin/app $service/bin/app
      cp workerd.capnp $service/workerd.capnp
      cp build/server.js build/client.js build/tailwind.css $service/build/
      cp src/index.html $service/src/index.html
      chmod +x $service/bin/app

      makeWrapper $service/bin/app $out/bin/app \
        --prefix PATH : ${lib.makeBinPath [ final.workerd ]}
      runHook postInstall
    '';
  };
in
{
  kerpa = (prev.kerpa or { }) // { inherit app; };
}
