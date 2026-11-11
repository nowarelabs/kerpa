{ src, vp }:
final: prev:
let
  inherit (prev) lib;
  nodejs = prev.nodejs_24;

  backendSrc = lib.cleanSourceWith {
    src = /. + builtins.unsafeDiscardStringContext (src + "/services/backend");
    filter = path: _type: !(builtins.elem (baseNameOf path) [ "node_modules" "build" "docs" ".git" ]);
  };

  vpDeps = vp.lib.fetchVpDeps {
    pname = "backend";
    pkgs = prev;
    src = backendSrc;
    hash = "sha256-LU8xWBuLzDhMsLbBZhNJtxq8v4SDRgxS2GCp++zseVI=";
  };

  backend = vp.lib.buildVpProject {
    pname = "backend";
    version = "0.1.0";
    pkgs = prev;
    src = backendSrc;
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
        description = "backend running on workerd";
        mainProgram = "backend";
        platforms = lib.platforms.unix;
      };
    };

    installPhase = ''
      runHook preInstall
      service=$out/libexec/backend

      mkdir -p $service/bin $service/build $service/src $out/bin
      cp bin/backend $service/bin/backend
      cp workerd.capnp $service/workerd.capnp
      cp build/server.js build/client.js build/tailwind.css $service/build/
      cp src/index.html $service/src/index.html
      chmod +x $service/bin/backend

      makeWrapper $service/bin/backend $out/bin/backend \
        --prefix PATH : ${lib.makeBinPath [ final.workerd ]}
      runHook postInstall
    '';
  };
in
{
  kerpa = (prev.kerpa or { }) // { inherit backend; };
}
