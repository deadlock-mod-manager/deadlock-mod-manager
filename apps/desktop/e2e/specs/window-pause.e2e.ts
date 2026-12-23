import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import {
  clickTrayIcon,
  minimizeFromTaskbar,
  restoreFromTaskbar,
} from "../support/native-window";
import { browser, expect } from "@wdio/globals";

const invoke = (
  command: string,
  input: Record<string, string | boolean> = {},
) =>
  browser.execute(
    (name, value) =>
      window["__TAURI_INTERNALS__"].invoke<boolean | null>(name, value),
    command,
    input,
  );

const setTray = (minimizeToTray: boolean, closeToTray: boolean) =>
  invoke("set_tray_behavior", { minimizeToTray, closeToTray });

const windowIs = (state: "is_visible" | "is_minimized") =>
  invoke(`plugin:window|${state}`, { label: "main" });

const pageBecomes = (state: DocumentVisibilityState, after: string) =>
  browser.waitUntil(
    () =>
      browser.execute(
        (expected) => document.visibilityState === expected,
        state,
      ),
    { timeoutMsg: `The page was not ${state} after ${after}` },
  );

const framesDrawn = () =>
  browser.execute(
    () =>
      new Promise<number>((resolve) => {
        let frames = 0;
        const count = () => {
          frames += 1;
          requestAnimationFrame(count);
        };
        requestAnimationFrame(count);
        setTimeout(() => resolve(frames), 1500);
      }),
  );

describe("Window and page visibility", () => {
  it("pauses the page while the window is away and wakes it on return", async () => {
    const { processId, roots } = await startApplication();
    await pageBecomes("visible", "startup");

    await minimizeFromTaskbar(processId);
    await pageBecomes("hidden", "minimizing");
    expect(await framesDrawn()).toBe(0);
    await restoreFromTaskbar(processId);
    await pageBecomes("visible", "restoring");

    await setTray(false, true);
    expect(await invoke("hide_to_tray_on_close")).toBe(true);
    await pageBecomes("hidden", "closing to the tray");
    expect(await windowIs("is_visible")).toBe(false);
    await clickTrayIcon(processId);
    await pageBecomes("visible", "returning from the tray");
    expect(await windowIs("is_visible")).toBe(true);
    expect(await framesDrawn()).toBeGreaterThan(0);

    await setTray(true, false);
    await minimizeFromTaskbar(processId);
    await pageBecomes("hidden", "minimizing to the tray");
    await browser.waitUntil(async () => !(await windowIs("is_visible")), {
      timeoutMsg: "Minimizing did not hide the window to the tray",
    });
    await clickTrayIcon(processId);
    await pageBecomes("visible", "returning from the tray again");
    expect(await windowIs("is_minimized")).toBe(false);

    await setTray(false, false);
    await closeApplication(roots.world, processId);
  });
});
