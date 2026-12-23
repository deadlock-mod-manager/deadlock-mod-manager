{
  lib,
  stdenv,
  rustPlatform,
  src,
  pnpm_12,
  fetchPnpmDeps,
  pnpmConfigHook,
  pkg-config,
  wrapGAppsHook4,
  copyDesktopItems,
  cef,
  cmake,
  ninja,
  desktop-file-utils,
  cairo,
  gdk-pixbuf,
  glib,
  glib-networking,
  gtk4,
  pango,
  aws-lc,
  openssl,
  sqlite,
  bzip2,
  makeDesktopItem,
  fontconfig,
  nodejs_26,
  protobuf,
}:

rustPlatform.buildRustPackage (finalAttrs: {
  pname = "deadlock-mod-manager";
  version = "nightly";
  inherit src;

  # No cargoRoot: Cargo.lock is at the repo root.
  buildAndTestSubdir = "apps/desktop";

  cargoHash = "sha256-fK3Ibu/3w5j3ctmUjKTXOeE9Wds1t6O2E/yGIBiCF34=";

  nativeBuildInputs = [
    rustPlatform.cargoSetupHook
    nodejs_26
    cmake
    ninja
    copyDesktopItems

    pnpmConfigHook
    pnpm_12
    pkg-config
    wrapGAppsHook4
    protobuf
  ];

  buildInputs = [
    cairo
    gdk-pixbuf
    glib
    glib-networking
    gtk4
    pango

    aws-lc
    openssl
    sqlite
    bzip2
    desktop-file-utils
  ];

  pnpmRoot = ".";
  pnpmDeps = fetchPnpmDeps {
    inherit (finalAttrs)
      pname
      version
      src
      ;
    pnpm = pnpm_12;
    fetcherVersion = 4;
    sourceRoot = "source";
    hash = "sha256-F+VV4Sv5lC+7hs275saNO/P2N05PLDoloTVXAFsTSxg=";
  };

  postPatch = ''
    substituteInPlace apps/desktop/src-tauri/tauri.conf.json \
      --replace '"createUpdaterArtifacts": true' '"createUpdaterArtifacts": false'
  '';

  dontUseCmakeConfigure = true;
  dontUseNinjaBuild = true;
  dontUseNinjaInstall = true;
  dontUseNinjaCheck = true;
  buildFeatures = [ "tauri/custom-protocol" ];
  preBuild = ''
    export CARGO_BUILD_BUILD_DIR="$PWD/target"
    pnpm --filter @deadlock-mods/desktop ui:build
  '';
  installPhase = ''
    runHook preInstall
    install -Dm755 "target/${stdenv.hostPlatform.rust.rustcTarget}/$cargoBuildType/deadlock-mod-manager" \
      "$out/bin/deadlock-mod-manager"
    install -Dm644 apps/desktop/src-tauri/icons/128x128.png \
      "$out/share/icons/hicolor/128x128/apps/deadlock-mod-manager.png"
    ln -s ${cef}/*.{so,pak,dat,bin,json} ${cef}/libvulkan.so.1 ${cef}/locales "$out/bin/"
    runHook postInstall
  '';

  env.CEF_PATH = cef;
  env.VITE_API_URL = "https://api.deadlockmods.app";

  # Skip tests that require network access
  checkFlags = [
    "--skip=download_manager::downloader::tests::test_download_file"
  ];

  # Chromium's executable shared libraries must stay beside the wrapped binary.
  dontWrapGApps = true;
  preFixup = ''
    gappsWrapperArgs+=(
      --set FONTCONFIG_FILE "${fontconfig.out}/etc/fonts/fonts.conf"
      --set DISABLE_UPDATE_DESKTOP_DATABASE 1
      --prefix PATH : ${lib.makeBinPath [ desktop-file-utils ]}
      --add-flags "--disable-auto-update"
    )
    wrapGApp "$out/bin/deadlock-mod-manager"
  '';

  desktopItems = [
    (makeDesktopItem {
      name = "deadlock-mod-manager";
      desktopName = "Deadlock Mod Manager Nightly";
      exec = "deadlock-mod-manager %u";
      terminal = false;
      type = "Application";
      icon = "deadlock-mod-manager";
      mimeTypes = [
        "x-scheme-handler/deadlock-mod-manager"
        "x-scheme-handler/deadlock-modmanager"
        "x-scheme-handler/dlmm"
      ];
      categories = [
        "Utility"
        "Game"
      ];
    })
  ];

  meta = {
    description = "Mod manager for the Valve game Deadlock";
    homepage = "https://github.com/deadlock-mod-manager/deadlock-mod-manager";
    license = lib.licenses.gpl3Plus;
    maintainers = with lib.maintainers; [
      mistyttm
      schromp
    ];
    platforms = [ "x86_64-linux" "aarch64-linux" ];
    mainProgram = "deadlock-mod-manager";
  };
})
