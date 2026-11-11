{ src, vp }:
final: prev:
let
  inherit (prev) lib;
  nodejs = prev.nodejs_24;

  dbSrc = lib.cleanSourceWith {
    src = /. + builtins.unsafeDiscardStringContext (src + "/services/db");
    filter = path: _type: !(builtins.elem (baseNameOf path) [ "node_modules" "build" "docs" ".git" ]);
  };

  vpDeps = vp.lib.fetchVpDeps {
    pname = "db";
    pkgs = prev;
    src = dbSrc;
    hash = "sha256-LU8xWBuLzDhMsLbBZhNJtxq8v4SDRgxS2GCp++zseVI=";
  };

  db = vp.lib.buildVpProject {
    pname = "db";
    version = "0.1.0";
    pkgs = prev;
    src = dbSrc;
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
        description = "db running on workerd";
        mainProgram = "db";
        platforms = lib.platforms.unix;
      };
    };

    installPhase = ''
      runHook preInstall
      service=$out/libexec/db

      mkdir -p $service/bin $service/build $service/src $out/bin
      cp bin/db $service/bin/db
      cp workerd.capnp $service/workerd.capnp
      cp build/server.js build/client.js build/tailwind.css $service/build/
      cp src/index.html $service/src/index.html
      chmod +x $service/bin/db

      makeWrapper $service/bin/db $out/bin/db \
        --prefix PATH : ${lib.makeBinPath [ final.workerd ]}
      runHook postInstall
    '';
  };
in
{
  kerpa = (prev.kerpa or { }) // { inherit db; };
}
