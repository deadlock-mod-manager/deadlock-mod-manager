{
  lib,
  rustPlatform,
  src,
  pnpm_12,
  fetchPnpmDeps,
  pnpmConfigHook,
  pkg-config,
  wrapGAppsHook3,
  desktop-file-utils,
  webkitgtk_4_1,
  cairo,
  gdk-pixbuf,
  glib,
  glib-networking,
  gtk3,
  libsoup_3,
  libayatana-appindicator,
  pango,
  aws-lc,
  openssl,
  sqlite,
  bzip2,
  gst_all_1,
  makeDesktopItem,
  fontconfig,
  cargo-tauri,
  nodejs_26,
  protobuf,
}:

rustPlatform.buildRustPackage (finalAttrs: {
  pname = "deadlock-mod-manager";
  version = "nightly";
  inherit src;

  # No cargoRoot: Cargo.lock is at the repo root.
  buildAndTestSubdir = "apps/desktop";

  cargoHash = "sha256-g3wR1alv2fY3K/IuW3vXsSejp8duzkifIapnAUrELd0=";

  nativeBuildInputs = [
    rustPlatform.cargoSetupHook cargo-tauri.hook nodejs_26

    pnpmConfigHook
    pnpm_12
    pkg-config
    wrapGAppsHook3
    protobuf
  ];

  buildInputs = [
    webkitgtk_4_1
    cairo
    gdk-pixbuf
    glib
    glib-networking
    gtk3
    libsoup_3
    # Only for tauri-cli's build-time lookup; the Linux build has no tray
    libayatana-appindicator
    pango

    aws-lc
    openssl
    sqlite
    bzip2
    desktop-file-utils

    gst_all_1.gstreamer
    gst_all_1.gst-plugins-base
    gst_all_1.gst-plugins-good
    gst_all_1.gst-plugins-bad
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
    hash = "sha256-jWh5lN+SSyQFR9krqIFn0fjrJIMWwT8HV/E7VKTzdMM=";
  };

  postPatch = ''
    substituteInPlace apps/desktop/src-tauri/tauri.conf.json \
      --replace '"createUpdaterArtifacts": true' '"createUpdaterArtifacts": false'
  '';

  # Environment variables
  env.VITE_API_URL = "https://api.deadlockmods.app";

  # Skip tests that require network access
  checkFlags = [
    "--skip=download_manager::downloader::tests::test_download_file"
  ];

  preFixup = ''
    gappsWrapperArgs+=(
      --set FONTCONFIG_FILE "${fontconfig.out}/etc/fonts/fonts.conf"
--set TAURI_DIST_DIR "$out/share/deadlock-modmanager/dist"

      --set DISABLE_UPDATE_DESKTOP_DATABASE 1
      --prefix PATH : ${lib.makeBinPath [ desktop-file-utils ]}
      --add-flags "--disable-auto-update"
    )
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
    platforms = lib.platforms.linux;
    mainProgram = "deadlock-mod-manager";
  };
})
