---
name: verify-desktop
description: Verify desktop UI, IPC and file changes in the running CEF dev app with Playwright MCP. Use for desktop bug reproduction, live checks and requests for proof in the app.
---

# Verify the desktop app

Read the [feature index](features/README.md) and the matching recipe. The user starts the dev app with `pnpm desktop:dev:cdp`. Never start or restart their server. Ordinary dev and release builds have no CDP endpoint.

CDP gives other local processes unauthenticated access to the app and its IPC. Use it only on a trusted machine for the duration of verification. This dev instance uses the user's real game files and library. Agree on any changes to their data first. Only one agent may drive it at a time. Finish edits before testing because hot reload interrupts operations.

## Connect

Run `node .agents/skills/verify-desktop/scripts/doctor.mjs` before connecting. It checks Vite, the app's CDP target and API health. If the check fails, report the failing line and wait for the user to resolve it. A local API needs its own services. The dev app can also use its default public API.

Use the project's `desktop` [Playwright MCP tools](references/mcp-tools.md). Check the existing page URL and Tauri identifier before interacting. Stop if they identify another app or browser. Never navigate an unrelated tab to Vite.

## Evidence

1. Save a screenshot and accessibility snapshot before the action in `.verify/desktop/<yyyymmdd-hhmm>-<feature-id>/`.
2. Exercise the real sidebar, buttons and switches. Use fresh snapshot refs after navigation. Wait for the expected state.
3. Save the resulting screenshot and snapshot. Confirm the effect with a read-only IPC call, another view, or the persisted value after navigating away and back. Save relevant output alongside the screenshots.
4. Restore the original profile, mods and settings, then confirm the restored state. Leave the user's app and dev server running. Tell the user when CDP is no longer needed.
5. Check the evidence files exist. Report the feature ID, entry points tested and any step left unverified.

## Regression coverage

Run the relevant isolated WebdriverIO case from the [feature index](features/README.md). See [testing](../../context/TESTING.md#proof-for-a-bug-fix) for regression requirements. Build while the user is not using the same checkout's debug binary. The harness uses a disposable world and its own CDP port.

```bash
pnpm --filter desktop e2e:build
pnpm --filter desktop e2e:doctor
pnpm --filter desktop e2e:test -- --case <case-id>
```

Set `DMM_E2E_CHROMEDRIVER` to a matching ChromeDriver executable if it is missing from PATH.
