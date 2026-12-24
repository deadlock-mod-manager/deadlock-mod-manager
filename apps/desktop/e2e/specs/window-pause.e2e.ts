import { writeFile } from "node:fs/promises";
import path from "node:path";
import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import {
  clickTrayIcon,
  measureUsage,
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

// Lets startup work finish, so the numbers show an app nobody is using.
const SETTLE_MS = 15_000;
const MEASURE_SECONDS = 10;

const idleUsage = async (processId: number) => {
  await browser.pause(SETTLE_MS);
  return measureUsage(processId, MEASURE_SECONDS);
};

describe("Window and page visibility", () => {
  it("pauses the page while the window is away and wakes it on return", async () => {
    const { processId, roots } = await startApplication();
    await pageBecomes("visible", "startup");
    const open = await idleUsage(processId);

    // First, while the page has the keyboard focus from startup: Windows hands
    // that to the window when the page hides, which must not wake it.
    await setTray(false, true);
    expect(await invoke("hide_to_tray_on_close")).toBe(true);
    await pageBecomes("hidden", "closing to the tray");
    expect(await windowIs("is_visible")).toBe(false);
    await clickTrayIcon(processId);
    await pageBecomes("visible", "returning from the tray");
    expect(await windowIs("is_visible")).toBe(true);
    expect(await framesDrawn()).toBeGreaterThan(0);

    await minimizeFromTaskbar(processId);
    await pageBecomes("hidden", "minimizing");
    expect(await framesDrawn()).toBe(0);
    // A trend to read across runs. CI machines are too noisy for a limit.
    await writeFile(
      path.join(roots.world, "artifacts", "idle-usage.json"),
      JSON.stringify({ open, minimized: await idleUsage(processId) }),
    );
    await restoreFromTaskbar(processId);
    await pageBecomes("visible", "restoring");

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
