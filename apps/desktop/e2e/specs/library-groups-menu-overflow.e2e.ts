import assert from "node:assert/strict";
import path from "node:path";
import { $, browser } from "@wdio/globals";
import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import { selectMods } from "../support/library-groups-actions";
import { OVERFLOW_GROUP_NAMES } from "../support/library-groups-fixtures";
import { ALPHA_MODS } from "../support/profile-fixtures";
import { navigate, waitForOverlaysClosed } from "../support/ui";

type MenuGeometry = {
  top: number;
  bottom: number;
  clientHeight: number;
  scrollHeight: number;
  overflowY: string;
  viewportHeight: number;
};

type MenuItemGeometry = { found: boolean; inside: boolean };

const menuSelector = '[role="menu"]';

// Radix portals a submenu after its parent menu, so the last open menu is the
// one under test for both the toolbar dropdown and the context-menu submenu.
const readMenu = () =>
  browser.execute((): MenuGeometry | null => {
    const menu = [
      ...document.querySelectorAll<HTMLElement>('[role="menu"]'),
    ].at(-1);
    if (!menu) return null;
    const rect = menu.getBoundingClientRect();
    return {
      top: rect.top,
      bottom: rect.bottom,
      clientHeight: menu.clientHeight,
      scrollHeight: menu.scrollHeight,
      overflowY: getComputedStyle(menu).overflowY,
      viewportHeight: window.innerHeight,
    };
  });

const readMenuItem = (label: string) =>
  browser.execute((text: string): MenuItemGeometry => {
    const menu = [
      ...document.querySelectorAll<HTMLElement>('[role="menu"]'),
    ].at(-1);
    if (!menu) return { found: false, inside: false };
    const item = [
      ...menu.querySelectorAll<HTMLElement>(
        '[role="menuitem"], [role="menuitemradio"]',
      ),
    ].find((candidate) => candidate.textContent?.trim() === text);
    if (!item) return { found: false, inside: false };
    const menuRect = menu.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    return {
      found: true,
      inside:
        itemRect.top >= menuRect.top && itemRect.bottom <= menuRect.bottom,
    };
  }, label);

const scrollMenu = (position: "start" | "end") =>
  browser.execute((toEnd: boolean) => {
    const menu = [
      ...document.querySelectorAll<HTMLElement>('[role="menu"]'),
    ].at(-1);
    if (!menu) throw new Error("The menu is not open");
    menu.scrollTop = toEnd ? menu.scrollHeight : 0;
  }, position === "end");

const waitForOverflowingMenu = () =>
  browser.waitUntil(
    async () => {
      const menu = await readMenu();
      return (
        menu !== null &&
        menu.scrollHeight > menu.clientHeight &&
        (menu.overflowY === "auto" || menu.overflowY === "scroll") &&
        menu.top >= 0 &&
        menu.bottom <= menu.viewportHeight
      );
    },
    {
      timeoutMsg:
        "The group menu never became scrollable inside the window instead of overflowing it",
    },
  );

const expectOverflowingGroupMenu = async () => {
  await waitForOverflowingMenu();
  const firstGroup = OVERFLOW_GROUP_NAMES[0];
  const lastGroup = OVERFLOW_GROUP_NAMES.at(-1);
  assert.ok(firstGroup && lastGroup, "The overflow fixture needs groups");

  assert.deepEqual(await readMenuItem(firstGroup), {
    found: true,
    inside: true,
  });
  assert.deepEqual(await readMenuItem(lastGroup), {
    found: true,
    inside: false,
  });

  await scrollMenu("end");
  assert.deepEqual(await readMenuItem(lastGroup), {
    found: true,
    inside: true,
  });

  await scrollMenu("start");
  assert.deepEqual(await readMenuItem(firstGroup), {
    found: true,
    inside: true,
  });
};

const openToolbarMenu = async (trigger: string) => {
  await waitForOverlaysClosed();
  await $(trigger).click();
  await browser.keys("ArrowDown");
  await $(menuSelector).waitForDisplayed();
};

const openContextMenu = async (modId: string) => {
  await waitForOverlaysClosed();
  await browser.execute((id: string) => {
    const card = document.querySelector<HTMLElement>(
      `[data-library-mod="${id}"]`,
    );
    if (!card) throw new Error(`The library card for ${id} is missing`);
    const rect = card.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const target = document.elementFromPoint(x, y);
    if (!target) throw new Error(`Nothing is under the library card ${id}`);
    target.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
      }),
    );
  }, modId);
  await $(menuSelector).waitForDisplayed();
};

const focusGroupSubmenu = () =>
  browser.execute(() => {
    const submenu = [
      ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ].find(
      (item) =>
        item.getAttribute("aria-haspopup") === "menu" &&
        item.textContent?.trim() === "Move to group",
    );
    if (!submenu) throw new Error("The Move to group submenu is missing");
    submenu.focus();
  });

describe("profile group menu overflow", () => {
  it("keeps every group reachable in the toolbar and context menus", async () => {
    const runtime = await startApplication();
    const world = runtime.roots.world;
    const [first] = ALPHA_MODS;
    assert.ok(first, "The overflow fixture needs a mod");
    await navigate("my-mods");
    await browser.waitUntil(() => $("button=Groups").isEnabled());
    await selectMods([first]);

    await openToolbarMenu("button=Move to group");
    await expectOverflowingGroupMenu();
    await browser.keys("Escape");
    await waitForOverlaysClosed();

    await openContextMenu(first);
    await focusGroupSubmenu();
    await browser.keys("ArrowRight");
    await expectOverflowingGroupMenu();
    await scrollMenu("end");
    await browser.saveScreenshot(
      path.join(world, "artifacts", "overflow-menu.png"),
    );
    await browser.keys("Escape");
    await browser.keys("Escape");
    await waitForOverlaysClosed();

    await openToolbarMenu("button=Groups");
    const shortMenu = await readMenu();
    assert.ok(shortMenu, "The groups menu did not open");
    assert.ok(
      shortMenu.scrollHeight <= shortMenu.clientHeight,
      "A short menu should not gain a scrollbar",
    );
    await browser.keys("Escape");
    await waitForOverlaysClosed();

    await browser.saveScreenshot(
      path.join(world, "artifacts", `${process.env.DMM_E2E_PHASE}.png`),
    );
    await closeApplication(world, runtime.processId);
  });
});
