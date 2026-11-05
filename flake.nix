{
  description = "Kerpa";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
  
  inputs.flake-utils = {
    url = "github:numtide/flake-utils";
    inputs.nixpkgs.follows = "nixpkgs";
  };

  inputs.devshell = {
    url = "github:numtide/devshell";
    inputs.nixpkgs.follows = "nixpkgs";
  };

  inputs.vp = {
    url = "github:Sylvance/vp.nix";
    inputs.nixpkgs.follows = "nixpkgs";
  };

  inputs.workerd = {
    url = "github:Sylvance/workerd.nix";
    inputs.nixpkgs.follows = "nixpkgs";
  };

  outputs = { self, flake-utils, devshell, nixpkgs, vp, workerd, ... }:
    flake-utils.lib.eachSystem [ "aarch64-darwin" "x86_64-linux" "aarch64-linux" ] (system:
      let
        services = {
          admin   = { vp = true; };
          app     = { vp = true; };
          backend = { vp = true; };
          cloud   = { vp = true; };
          db      = { vp = true; };
          desktop = { vp = true; };
        };

        serviceNames = builtins.attrNames services;

        serviceOverlays = lib.mapAttrsToList (name: cfg:
          import ./nix/overlays/${name}.nix ({ src = self; } // lib.optionalAttrs cfg.vp { inherit vp; })
        ) services;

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

        servicePackages = lib.genAttrs serviceNames (n: pkgs.${n});
        serviceApps     = lib.mapAttrs (_: mkApp) servicePackages;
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
