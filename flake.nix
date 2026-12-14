{
  description = "Deadlock Mod Manager - A mod manager for the Valve game Deadlock";

  # CI pushes nightly builds here, so users can download them instead of compiling
  nixConfig = {
    extra-substituters = [ "https://deadlock-mod-manager.cachix.org" ];
    extra-trusted-public-keys = [
      "deadlock-mod-manager.cachix.org-1:wUjtzL6yN2i9zTq1YrXHBr0mx3LP7tBGsosk3N+/A/M="
    ];
  };

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
    rust-overlay = {
      url = "github:oxalica/rust-overlay";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      flake-utils,
      rust-overlay,
    }:
    let
      # CEF binary archives are pinned for both Linux architectures.
      linuxSystems = [
        "x86_64-linux"
        "aarch64-linux"
      ];
    in
    # Dev shells and packages for Linux systems only
    flake-utils.lib.eachSystem linuxSystems (
      system:
      let
        overlays = [ (import rust-overlay) ];
        pkgs = import nixpkgs {
          inherit system overlays;
        };
        isLinux = builtins.elem system linuxSystems;
        cef = pkgs.callPackage ./cef.nix { };

        # Rust toolchain for Tauri and native libraries
        rustToolchain = pkgs.rust-bin.stable.latest.default.override {
          extensions = [
            "rust-src"
            "rust-analyzer"
            "clippy"
          ];
          targets = 
            if system == "x86_64-linux" then [ "x86_64-unknown-linux-gnu" ]
            else if system == "aarch64-linux" then [ "aarch64-unknown-linux-gnu" ]
            else [ ];
        };

        # System libraries needed for Tauri
        tauriLibraries = with pkgs; [
          gtk4
          cairo
          gdk-pixbuf
          glib
          dbus
          openssl
          librsvg
          glib-networking
        ];

        # Build inputs for native development
        buildInputs =
          with pkgs;
          tauriLibraries
          ++ [
            pkg-config
            openssl.dev
          ];

        # Native build inputs (compilers, linkers, etc.)
        nativeBuildInputs = with pkgs; [
          pkg-config
          makeWrapper
        ];

        # Development libraries for linking (reuse tauriLibraries)
        libraries = tauriLibraries;

        # The nightly's store path follows its source. Leave out repository docs
        # and maintenance files the build doesn't read, so a commit touching only
        # those can reuse a nightly CI already pushed to Cachix. Keep the whole
        # pnpm workspace, lockfiles and scripts: the dependency hashes depend on them.
        nightlySrc = pkgs.lib.fileset.toSource {
          root = ./.;
          fileset = pkgs.lib.fileset.difference ./. (
            pkgs.lib.fileset.unions (
              map pkgs.lib.fileset.maybeMissing [
                ./.agents
                ./.changeset
                ./.coderabbit.yaml
                ./.cursor
                ./.dockerignore
                ./.github
                ./distribution
                ./docs
                ./infrastructure
                ./rfcs
                ./skills-lock.json
                ./AGENTS.md
                ./AI_POLICY.md
                ./CLAUDE.md
                ./CODE_OF_CONDUCT.md
                ./CONTRIBUTING.md
                ./README.md
                ./SECURITY.md
                ./THIRD-PARTY-NOTICES.md
              ]
            )
          );
        };

      in
      {
        # Packages only available on Linux
        packages = pkgs.lib.optionalAttrs isLinux {
          # Desktop application (main mod manager)
          # cargoHash is managed by CI workflow
          default = pkgs.callPackage ./package.nix {
            src = nightlySrc;
            inherit cef;
          };

          nightly = self.packages.${system}.default;

          # Desktop E2E harness build: mirrors `pnpm e2e:build` (e2e-harness
          # feature, harness frontend, e2e Tauri config) but keeps the Nix
          # packaging and wrapper so scenarios exercise what Nix users run.
          e2e = self.packages.${system}.default.overrideAttrs (prev: {
            cargoBuildType = "debug";
            cargoBuildFeatures = prev.cargoBuildFeatures ++ [ "e2e-harness" ];
            env = prev.env // {
              VITE_DMM_E2E_HARNESS = "1";
              TAURI_CONFIG = builtins.readFile ./apps/desktop/src-tauri/tauri.e2e.conf.json;
            };
            # The default package already runs the Rust tests.
            doCheck = false;
          });

          # Native FFI libraries for Bun
          vpk-parser = pkgs.callPackage ./packages/vpk-parser/package.nix {
            inherit rustToolchain;
            src = self;
          };

          kv-parser = pkgs.callPackage ./packages/kv-parser/package.nix {
            inherit rustToolchain;
            src = self;
          };
        };

        # Dev shell only available on Linux
        devShells = pkgs.lib.optionalAttrs isLinux {
          default = pkgs.mkShell {
            inherit buildInputs nativeBuildInputs;
            CEF_PATH = cef;

            packages = with pkgs; [
              # Rust toolchain
              rustToolchain
              cargo-watch
              cargo-edit

              # Node.js ecosystem
              nodejs_26
              pnpm_12
              bun

              # Development tools
              turbo
              lefthook
              git

              # Docker and container tools
              docker
              docker-compose

              # Database tools
              postgresql
              redis

              # Build tools
              gnumake
              cmake
              ninja
              protobuf
              gcc

              # Additional utilities
              ripgrep
              fd
              jq
            ];

            shellHook = ''
              export LD_LIBRARY_PATH=${pkgs.lib.makeLibraryPath libraries}:$LD_LIBRARY_PATH
              export GIO_EXTRA_MODULES="${pkgs.glib-networking}/lib/gio/modules"
              export PKG_CONFIG_PATH="${pkgs.openssl.dev}/lib/pkgconfig:$PKG_CONFIG_PATH"
              export RUST_SRC_PATH="${rustToolchain}/lib/rustlib/src/rust/library"

              # Rust environment
              export CARGO_HOME="$PWD/.cargo"
              export RUSTUP_HOME="$PWD/.rustup"

              # Set up pnpm
              export PNPM_HOME="$HOME/.local/share/pnpm"
              export PATH="$PATH:$PNPM_HOME"

              # Development environment defaults
              export DATABASE_URL="postgresql://turborepo:123456789@localhost:5435/turborepo"
              export REDIS_URL="redis://localhost:6379"
              export NODE_ENV="development"
            '';

            # Rust environment
            RUST_BACKTRACE = "1";
            CARGO_TARGET_DIR = "./target";
          };
        };
      }
    );
}
