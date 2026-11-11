{ src, vp }:
final: prev:
let
  inherit (prev) lib;
  nodejs = prev.nodejs_24;

  cloudSrc = lib.cleanSourceWith {
    src = /. + builtins.unsafeDiscardStringContext (src + "/services/cloud");
    filter = path: _type: !(builtins.elem (baseNameOf path) [ "node_modules" "build" "docs" ".git" ]);
  };

  vpDeps = vp.lib.fetchVpDeps {
    pname = "cloud";
    pkgs = prev;
    src = cloudSrc;
    hash = "sha256-LU8xWBuLzDhMsLbBZhNJtxq8v4SDRgxS2GCp++zseVI=";
  };

  cloud = vp.lib.buildVpProject {
    pname = "cloud";
    version = "0.1.0";
    pkgs = prev;
    src = cloudSrc;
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
        description = "cloud running on workerd";
        mainProgram = "cloud";
        platforms = lib.platforms.unix;
      };
    };

    installPhase = ''
      runHook preInstall
      service=$out/libexec/cloud

      mkdir -p $service/bin $service/build $service/src $out/bin
      cp bin/cloud $service/bin/cloud
      cp workerd.capnp $service/workerd.capnp
      cp build/server.js build/client.js build/tailwind.css $service/build/
      cp src/index.html $service/src/index.html
      chmod +x $service/bin/cloud

      makeWrapper $service/bin/cloud $out/bin/cloud \
        --prefix PATH : ${lib.makeBinPath [ final.workerd ]}
      runHook postInstall
    '';
  };
in
{
  kerpa = (prev.kerpa or { }) // { inherit cloud; };
}
