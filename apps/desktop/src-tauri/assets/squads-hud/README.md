# Squads icon HUD

`squads_hud_icons_dir.vpk` is a small addon that shows Squads hero portraits in the game's top bar and kill feed. The desktop app embeds it (`src-tauri/src/squads/hud.rs`) and installs it as a managed mod named "Squads icon HUD" while next-match skins are on.

It holds two files:

- `panorama/layout/hud.vxml_c`: Valve's retail HUD layout, unchanged except for one `<scripts>` include of the script below.
- `panorama/scripts/squads_icons.vjs_c`: compiled from `src/panorama/scripts/squads_icons.vjs`. It swaps hero portraits for the images in the map overlays that next-match skins write under `panorama/images/squads/g<N>/`. Without those overlays it finds no marker file and changes nothing.

## Rebuild after a game update

The layout replaces the game's own, so the pak must match the game's current `hud.vxml_c`. Before each launch the app reads that entry's CRC32 and size from `pak01_dir.vpk` and leaves the icon HUD out when they differ from the values it was built from. Next-match skins keep working without it.

When a game update changes `panorama/layout/hud.vxml_c`:

1. Decompile the current layout from the game's `game/citadel/pak01_dir.vpk` with Source2Viewer-CLI and replace `src/panorama/layout/hud.vxml`. Add the `<scripts>` block back after `<styles>`:

   ```xml
   <scripts>
     <include src="s2r://panorama/scripts/squads_icons.vjs" />
   </scripts>
   ```

2. Build with the Deadlock workshop tools:

   ```powershell
   ./build.ps1 -ToolsRoot <workshop tools root> -Source2Viewer <path to Source2Viewer-CLI.exe>
   ```

   The script compiles into the tools' addon staging folders, packs the result over `squads_hud_icons_dir.vpk` and removes the staging folders. It never writes into the game folder.

3. Update `BUILT_FROM` in `src-tauri/src/squads/hud.rs` with the CRC32 and size of the game's new `hud.vxml_c` entry, as `pak01_dir.vpk`'s directory lists them (size is preload bytes plus entry length).
4. Check the constants against an installed game: `DMM_GAME_PATH=<game folder> cargo test --lib squads_hud -- --ignored`.

## Reference

Current build, from game build 11287645:


| | |
| --- | --- |
| Game `hud.vxml_c` CRC32 | `0x0362d47e` |
| Game `hud.vxml_c` size | 12551 bytes |
| `squads_hud_icons_dir.vpk` size | 46220 bytes |
| `squads_hud_icons_dir.vpk` SHA-256 | `8a4a2718db2d41645946ea8cb33aca42a671b68d2c37e15ce244307c0703f4f4` |
