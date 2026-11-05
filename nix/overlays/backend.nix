{ src, vp }:
final: prev:
let
  inherit (prev) lib;
  nodejs = prev.nodejs_24;

  backendSrc = lib.cleanSourceWith {
    src = /. + builtins.unsafeDiscardStringContext (src + "/services/backend");
    filter = path: _type: !(builtins.elem (baseNameOf path) [ "node_modules" "build" ".git" ]);
  };

  vpDeps = vp.lib.fetchVpDeps {
    pname = "backend";
    pkgs = prev;
    src = backendSrc;
    hash = "sha256-Jmpq8uqiF6b6c2y7RwHTalo3gHAu2DT7hw8edN70Vyc=";
  };

  backend = vp.lib.buildVpProject {
    pname = "backend";
    version = "0.1.0";
    pkgs = prev;
    src = backendSrc;
    inherit vpDeps;
    node = nodejs;
    buildScript = ''
      # The build type-checks every .sql file against the pos-db SQLite file
      # named in `.reylo.yaml`, which a fresh sandbox has never had. Materialise
      # that schema from the committed migrations so reylo can open it.
      reylo_db=$(sed -n 's#^direct_url: sqlite://\(.*\)#\1#p' .reylo.yaml)
      mkdir -p "$(dirname "$reylo_db")"
      for migration in src/db/migrations/*.sql; do
        sqlite3 "$reylo_db" < "$migration"
      done
      vp run build
    '';
    nativeBuildInputs = [
      prev.makeWrapper
      prev.cacert
      prev.sqlite
    ];
    env = {
      # Nix's stdenv points SSL_CERT_FILE at /no-cert-file.crt in the sandbox;
      # give vp a real bundle so it does not warn (and can verify TLS).
      SSL_CERT_FILE = "${prev.cacert}/etc/ssl/certs/ca-bundle.crt";
      NIX_SSL_CERT_FILE = "${prev.cacert}/etc/ssl/certs/ca-bundle.crt";
      meta = {
        description = "Cap'n Web service on workerd with a loopback SQLite database";
        mainProgram = "backend";
        platforms = lib.platforms.unix;
      };
    };
    installPhase = ''
      runHook preInstall

      # What `workerd serve` actually reads: the launcher, its config, and the
      # single module the config embeds. Everything else in the build directory
      # — node_modules, sources, the Vite+ home, the reylo analysis cache, the
      # schema database built for the type-check — is build-only.
      service=$out/libexec/backend

      mkdir -p $service/bin $service/build $out/bin
      cp bin/backend $service/bin/backend
      cp workerd.capnp $service/workerd.capnp
      cp build/index.js $service/build/index.js
      chmod +x $service/bin/backend

      # No PORT here: bin/backend already defaults it to 5173, and a wrapper
      # that exported it would override the caller's choice. The checkout-only
      # `vp run build` in the launcher never fires in the store, so node is not
      # needed — only the workerd host.
      makeWrapper $service/bin/backend $out/bin/backend \
        --prefix PATH : ${lib.makeBinPath [ final.workerd ]}
      runHook postInstall
    '';
  };
in
{
  kerpa = (prev.kerpa or { }) // { inherit backend; };
}
