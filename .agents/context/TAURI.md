# Tauri conventions

Use the published [Tauri 3 alpha](https://v3.tauri.app/start/migrate/from-tauri-2/) crates and npm packages. Keep Rust and JavaScript plugins on compatible releases. Check both lockfiles and let the CLI verify versions.

## CEF

- All desktop builds use [CEF](https://v3.tauri.app/develop/cef/). The first build downloads Chromium. Run direct Cargo commands in `apps/desktop`.
- Standard builds include experimental external plugins. Keep guest views in opaque sandboxed frames and test navigation, IPC isolation and revocation with the `external-plugin` E2E scenario.
- Keep Linux file dialogs on the desktop portal. A separate GTK event loop can dispatch CEF callbacks on the wrong thread.
- When updating CEF, match the Chromium build in ChromeDriver, Nix and CI. Check Windows installer files and Linux dependencies before shipping.

## Capabilities and verification

Use the schema bundled with the workspace CLI. Define permissions in `apps/desktop/src-tauri/capabilities/`. Scope fixture permissions to the isolated E2E world in the Rust setup hook.

For desktop UI, IPC or command verification, use [verify-desktop](../skills/verify-desktop/SKILL.md). The user starts the dev app. Keep unauthenticated CDP disabled outside opt-in debug sessions and isolated tests.
