{
  description = "Kerpa";

  inputs.devshell.url = "github:numtide/devshell";
  inputs.flake-utils.url = "github:numtide/flake-utils";

  inputs.flake-compat = {
    url = "github:edolstra/flake-compat";
    flake = false;
  };

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  inputs.vp.url = "github:Sylvance/vp.nix";
  inputs.workerd.url = "github:Sylvance/workerd.nix";

  outputs = { self, flake-utils, devshell, nixpkgs, vp, workerd, ... }:
    flake-utils.lib.eachSystem [ "aarch64-darwin" "x86_64-linux" "aarch64-linux" ] (system:
      let
        serviceNames = [
          "admin"
          "app"
          "backend"
          "cloud"
          "db"
          "desktop"
        ];

        serviceOverlays = [
          (import ./nix/overlays/admin.nix { src = self; inherit vp; })
          (import ./nix/overlays/app.nix { src = self; inherit vp; })
          (import ./nix/overlays/backend.nix { src = self; inherit vp; })
          (import ./nix/overlays/cloud.nix { src = self; inherit vp; })
          (import ./nix/overlays/db.nix { src = self; inherit vp; })
          (import ./nix/overlays/desktop.nix { src = self; inherit vp; })
        ];

        overlays = [
          devshell.overlays.default
          vp.overlays.default
          workerd.overlays.default
        ] ++ serviceOverlays;

        pkgs = import nixpkgs {
          inherit system overlays;
        };

        lib = pkgs.lib;

        mkApp = drv: flake-utils.lib.mkApp { inherit drv; };

        servicePackages = builtins.listToAttrs (map (name: {
          name = name;
          value = pkgs.${name};
        }) serviceNames);

        serviceApps = builtins.listToAttrs (map (name: {
          name = name;
          value = mkApp pkgs.${name};
        }) serviceNames);
      in
      {
        packages = servicePackages // {};
        apps = serviceApps // {};

        devShells.default = pkgs.devshell.mkShell {
          devshell.name = "kerpa.dev";

          packages = [
            pkgs.nodejs_24
            pkgs.vp
            pkgs.pnpm
            pkgs.typescript
            pkgs.typescript-language-server
            pkgs.httpyac
            pkgs.cargo-tauri
            pkgs.stdenv.cc
            pkgs.gnumake
            pkgs.pkg-config
            pkgs.workerd
            pkgs.go
            pkgs.rustc
            pkgs.cargo
            pkgs.rustfmt
          ];

          commands = [
            {
              name = "hello";
              category = "monorepo";
              help = "Say hello world";
              command = ''
                echo "hello world"
              '';
            }
          ] ++ map (name: {
            name = name;
            category = "services";
            help = "Run the ${name} service";
            command = "$PRJ_ROOT/services/${name}/bin/${name} \"$@\"";
          }) serviceNames;

          env = [
            {
              name = "PATH";
              eval =
                lib.concatMapStringsSep ":" (name: "$PRJ_ROOT/services/${name}/bin") serviceNames
                + ":$PRJ_ROOT/node_modules/.bin:$PATH";
            }
          ];
        };
      }
    );
}
