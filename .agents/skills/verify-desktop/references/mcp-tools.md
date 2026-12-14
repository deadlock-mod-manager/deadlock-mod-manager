# Playwright MCP tools for CEF

Use the project's `desktop` server. It attaches to the existing CEF instance at `http://127.0.0.1:9223`. Read the connected tool schemas before use.

| Goal | Tool |
| --- | --- |
| Identify the dev page | `browser_tabs` with the list action and `browser_evaluate` |
| Inspect roles and refs | `browser_snapshot` |
| Capture visible state | `browser_take_screenshot` |
| Interact | `browser_click`, `browser_type`, `browser_press_key` |
| Wait for text | `browser_wait_for` |
| Inspect console errors | `browser_console_messages` |
| Read state or invoke a Rust command | `browser_evaluate` with a function |

Verify the origin is `http://localhost:1420` and the identifier is `dev.stormix.deadlock-mod-manager` using this evaluation function.

```javascript
async () => ({ origin: location.origin, identifier: await window.__TAURI__.app.getIdentifier() })
```

Use read-only invocations to confirm a side effect. For example, read the default profile's installed VPKs with the following function.

```javascript
() => window.__TAURI__.core.invoke("get_profile_installed_vpks", { profileFolder: null })
```

CDP exposes the webview. Native file pickers and Rust IPC traces require separate evidence from the isolated E2E harness or application logs. Avoid closing the attached tab or browser.
