{ src, vp }:
final: prev:
let
  inherit (prev) lib;
  nodejs = prev.nodejs_24;

  adminSrc = lib.cleanSourceWith {
    src = /. + builtins.unsafeDiscardStringContext (src + "/services/admin");
    filter = path: _type: !(builtins.elem (baseNameOf path) [ "node_modules" "build" "docs" ".git" ]);
  };

  vpDeps = vp.lib.fetchVpDeps {
    pname = "admin";
    pkgs = prev;
    src = adminSrc;
    hash = "sha256-LU8xWBuLzDhMsLbBZhNJtxq8v4SDRgxS2GCp++zseVI=";
  };

  admin = vp.lib.buildVpProject {
    pname = "admin";
    version = "0.1.0";
    pkgs = prev;
    src = adminSrc;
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
        description = "admin running on workerd";
        mainProgram = "admin";
        platforms = lib.platforms.unix;
      };
    };

    installPhase = ''
      runHook preInstall
      service=$out/libexec/admin

      mkdir -p $service/bin $service/build $service/src $out/bin
      cp bin/admin $service/bin/admin
      cp workerd.capnp $service/workerd.capnp
      cp build/server.js build/client.js build/tailwind.css $service/build/
      cp src/index.html $service/src/index.html
      chmod +x $service/bin/admin

      makeWrapper $service/bin/admin $out/bin/admin \
        --prefix PATH : ${lib.makeBinPath [ final.workerd ]}
      runHook postInstall
    '';
  };
in
{
  # `nix-update admin --flake --use-update-script` refreshes the fixed-output
  # `fetchVpDeps` hash through the shared script, instead of editing it by hand.
  #
  # `src` and `version` are named again here on purpose. `buildVpProject` defines
  # them inside vp.nix, so their `unsafeGetAttrPos` points into that flake's store
  # path and `nix-update` refuses it — it can only report positions it is able to
  # edit. Naming them in this overlay makes this file their owner.
  kerpa = (prev.kerpa or { }) // {
    admin = admin.overrideAttrs (old: {
      inherit (old) src version;
      passthru = (old.passthru or { }) // { updateScript = ../update-vp-deps.sh; };
    });
  };
}
