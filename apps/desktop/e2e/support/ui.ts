import path from "node:path";
import { pathToFileURL } from "node:url";
import { $, browser, expect } from "@wdio/globals";
import type { ChainablePromiseElement } from "webdriverio";
import { step } from "./evidence";

// ChromeDriver attaches after CEF starts, without its window automation extension.
export const resizeWindow = async (width: number) => {
  await browser.execute(
    (targetWidth: number) =>
      window["__TAURI_INTERNALS__"].invoke("plugin:window|set_size", {
        label: "main",
        value: { Logical: { width: targetWidth, height: 800 } },
      }),
    width,
  );
  await browser.waitUntil(
    async () => (await browser.execute(() => window.innerWidth)) === width,
  );
};

/**
 * The world's WebView detects the host's language, and number formats follow
 * it (3,63 on a German Windows). Pin English, so assertions hold on any host
 * and survive community translations.
 */
export const pinEnglish = async () => {
  const language = await browser.execute(() =>
    localStorage.getItem("i18nextLng"),
  );
  if (language === "en") return;
  await browser.execute(() => localStorage.setItem("i18nextLng", "en"));
  await browser.refresh();
  await $('a[href="/stats"]').waitForClickable();
};

export const captureView = async (world: string, name: string) => {
  await browser.waitUntil(() =>
    browser.execute(() =>
      document
        .getAnimations()
        .every(
          (animation) =>
            animation.playState !== "running" ||
            animation.effect?.getTiming().iterations === Infinity,
        ),
    ),
  );
  await browser.saveScreenshot(path.join(world, "artifacts", name));
};

export const navigate = (
  destination:
    | "mods"
    | "my-mods"
    | "downloads"
    | "settings"
    | "experimental"
    | "skins"
    | "stats"
    | "performance",
) =>
  step(`open ${destination}`, async () => {
    const link = await $(`a[href="/${destination}"]`);
    await link.waitForClickable();
    await link.click();
    await expect(browser).toHaveUrl(expect.stringContaining(`/${destination}`));
  });
/** The Library stays mounted behind the Store and shows the same titles. */
export const storeCard = (name: string) =>
  `[aria-busy="false"] [title="${name}"]`;
export const reveal = async (
  element: ChainablePromiseElement,
): Promise<void> => {
  await element.waitForExist();
  await browser.execute(
    (node: HTMLElement) =>
      node.scrollIntoView({ block: "center", behavior: "instant" }),
    await element,
  );
  await browser.waitUntil(() => element.isDisplayed({ withinViewport: true }), {
    timeoutMsg: "Target did not become visible in the viewport",
  });
};
/**
 * Sonner pauses toasts while the pointer rests on them, and the pointer stays
 * where the last click left it. Move it away so toasts expire as they would
 * once a user's mouse moves on.
 */
export const movePointerAway = () =>
  browser.action("pointer").move({ x: 0, y: 0, origin: "viewport" }).perform();
/**
 * Radix menus open on pointerdown, which a WebDriver click does not deliver
 * reliably; like the ordering menu elsewhere in the suite, focus the trigger
 * and open it from the keyboard.
 */
export const openMenu = async (trigger: ChainablePromiseElement) => {
  await trigger.waitForClickable();
  await trigger.click();
  if ((await trigger.getAttribute("aria-expanded")) !== "true") {
    await expect(trigger).toBeFocused();
    await browser.keys("ArrowDown");
  }
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
};
// A closing Radix dialog or menu keeps body pointer-events disabled until its
// exit animation ends, so a trigger clicked meanwhile never opens.
export const waitForOverlaysClosed = () =>
  browser.waitUntil(
    () =>
      browser.execute(
        () =>
          document.body.style.pointerEvents !== "none" &&
          !document.querySelector('[role="dialog"], [role="menu"]'),
      ),
    { timeoutMsg: "A dialog or menu did not finish closing" },
  );
// React can replace the matching node between polls.
export const waitForDisplayed = (selector: string) =>
  browser.waitUntil(async () => (await $(selector)).isDisplayed(), {
    timeoutMsg: `${selector} was not displayed`,
  });
export const waitForClickable = (selector: string) =>
  browser.waitUntil(async () => (await $(selector)).isClickable(), {
    timeoutMsg: `${selector} never became clickable`,
  });
export const openOrdering = () =>
  step("open mod ordering", async () => {
    await expect($('[role="dialog"]')).not.toBeDisplayed();
    await openMenu($('button[aria-label="More actions"]'));
    await $(
      '//*[@role="menuitem" and normalize-space()="Change Mods Order"]',
    ).click();
    await $('[aria-roledescription="sortable"]').waitForDisplayed();
  });
export const activateProfile = (name: string) =>
  step(`activate profile ${name}`, async () => {
    await waitForOverlaysClosed();
    await $('button[aria-label="Active Profile"]').click();
    const toggle = `[role="switch"][aria-label="Activate ${name} profile"]`;
    await waitForClickable(toggle);
    await $(toggle).click();
    await expect($(toggle)).toHaveAttribute("aria-checked", "true");
    await browser.keys("Escape");
    await expect($('button[aria-label="Active Profile"]')).toHaveText(
      expect.stringContaining(name),
    );
  });
export const selectDownloads = (names: readonly string[]) =>
  step("select archive downloads", async () => {
    const dialog = await $('[role="dialog"]');
    await dialog.waitForDisplayed();
    await expect(dialog.$("button=Download Selected")).toBeDisabled();
    for (const name of names) {
      const checkbox = await dialog.$(`[id="download-option-${name}"]`);
      await expect(checkbox).toHaveAttribute("aria-checked", "false");
      await checkbox.click();
    }
    await dialog.$("button=Download Selected").click();
    await expect(dialog).not.toBeDisplayed();
  });
export const deselectInstallFile = (archiveName: string, filePath: string) =>
  step(`deselect ${archiveName}: ${filePath}`, async () => {
    const dialog = await $('[role="dialog"]');
    await dialog.waitForDisplayed();
    const identity = JSON.stringify([archiveName, filePath]);
    const selector = await browser.execute(
      (value: string) => `[data-install-file="${CSS.escape(value)}"]`,
      identity,
    );
    const row = await dialog.$(selector);
    await row.click();
    await expect(row.$('[role="checkbox"]')).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });
export const openModTab = (value: string, name: string) =>
  step(`open the ${name} tab`, async () => {
    const tab = await $(`[role="tab"][id$="-trigger-${value}"]`);
    await reveal(tab);
    await tab.waitForClickable();
    await tab.click();
    if ((await tab.getAttribute("aria-selected")) !== "true") {
      await expect(tab).toBeFocused();
      await browser.keys("Enter");
    }
    await expect(tab).toHaveAttribute("aria-selected", "true");
  });
// The mod page keeps active files under its Files tab.
export const openFilesTab = () => openModTab("files", "Files");
export const selectedHero = (hero: string) =>
  $(`//header//h1[normalize-space()="${hero}"]`);
export const installedFiles = () => $('[data-testid="installed-files"]');
export const activeFiles = () => $('[data-testid="active-vpks"]');

/** Radix menus open on keyboard input under the embedded driver. */
export const openAddLocalMod = async () => {
  const menu = await $('[data-testid="interchange-import-menu"]');
  await menu.waitForClickable();
  await menu.click();
  await browser.keys("ArrowDown");
  await $('[data-testid="add-local-mod"]').click();
};

export const ADD_MODS_DROP_AREA =
  '[role="button"][aria-label="Drop files/folders here, or click to select"]';

/**
 * Drops files on the open Add Mods dialog as file:// paths, which take the
 * same route as files picked in the native dialog.
 */
export const dropFilePaths = async (filePaths: string[]) => {
  await $(ADD_MODS_DROP_AREA).waitForClickable();
  await browser.execute(
    (selector: string, uris: string) => {
      const transfer = new DataTransfer();
      transfer.setData("text/uri-list", uris);
      document.querySelector(selector)?.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    },
    ADD_MODS_DROP_AREA,
    filePaths.map((filePath) => pathToFileURL(filePath).href).join("\r\n"),
  );
};
