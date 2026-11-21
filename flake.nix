{
  description = "Kerpa";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
  
  inputs.flake-utils = {
    url = "github:numtide/flake-utils";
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
        lib = nixpkgs.lib;

        serviceNames = [
          "admin"
          "ai"
          "analytics"
          "app"
          "backend"
          "cli"
          "cloud"
          "db"
          "desktop"
          "docs"
          "extensions"
          "infra"
          "iot"
          "jobs"
          "mobile"
          "tv"
          "watch"
          "web"
        ];

        # The workspace source and its pnpm store, shared by every service. It
        # comes first so the service overlays can read `prev.kerpa.workspace`.
        workspaceOverlay = import ./nix/overlays/workspace.nix {
          src = self;
          inherit vp;
        };

        serviceOverlays = map (
          name: import ./nix/overlays/${name}.nix { inherit vp; }
        ) serviceNames;

        pkgs = import nixpkgs {
          inherit system;
          overlays = [
            devshell.overlays.default
            vp.overlays.default
            workerd.overlays.default
            workspaceOverlay
          ] ++ serviceOverlays;
        };

        mkApp = drv:
          flake-utils.lib.mkApp { inherit drv; }
          // { meta.description = drv.meta.description or "Run ${drv.pname}"; };

        servicePackages = lib.genAttrs serviceNames (n: pkgs.kerpa.${n});
        serviceApps     = lib.mapAttrs (_: mkApp) servicePackages;
      in
      {
        packages = servicePackages // { default = pkgs.kerpa.backend; };
        apps     = serviceApps     // { default = serviceApps.backend; };

        formatter = pkgs.nixfmt;

        devShells.default = pkgs.devshell.mkShell {
          devshell.name = "kerpa.dev";

          packages = [
            pkgs.nodejs_24
            pkgs.vp
            pkgs.pnpm
            pkgs.nix-update
            pkgs.typescript-language-server
            pkgs.httpyac
            pkgs.cargo-tauri
            pkgs.rustc
            pkgs.cargo
            pkgs.rustfmt
            pkgs.stdenv.cc
            pkgs.gnumake
            pkgs.pkg-config
            pkgs.workerd
            pkgs.go
          ] ++ lib.optionals pkgs.stdenv.hostPlatform.isLinux [
            pkgs.webkitgtk_4_1
            pkgs.gtk3
            pkgs.libsoup_3
            pkgs.openssl
            pkgs.librsvg
          ];

          commands = map (name: {
            name = name;
            category = "services";
            help = "Run the ${name} service";
            command = "$PRJ_ROOT/services/${name}/bin/${name} \"$@\"";
          }) serviceNames;

          env = [
            { name = "PATH"; eval = "$PRJ_ROOT/node_modules/.bin:$PATH"; }
          ];
        };
      }
    );
}
