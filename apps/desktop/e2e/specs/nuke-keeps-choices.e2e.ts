import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { $, browser, expect } from "@wdio/globals";
import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import { step } from "../support/evidence";
import { fixAllInDialog, waitForStatus } from "../support/fixed-status";
import {
  holdNextIpcReply,
  ipcReplyHeld,
  releaseHeldIpcReply,
} from "../support/ipc-hold";
import {
  alertStatus,
  openModPage,
  ORIGINAL_FILES,
  reinstalled,
  settle,
} from "../support/reinstall-choices";
import {
  CHOICES,
  NUKE_LOAD_ORDER,
  REINSTALLED_MOD,
} from "../support/reinstall-choices-fixtures";
import {
  activateProfile,
  navigate,
  openMenu,
  reveal,
  waitForOverlaysClosed,
} from "../support/ui";

const expected = { ...ORIGINAL_FILES, loadOrder: NUKE_LOAD_ORDER };
const nukeMenuItem =
  '//*[@role="menuitem" and normalize-space()="Nuke & Reinstall"]';
const fileSelector = () => $('[role="dialog"]:has([data-install-file])');
const card = `[data-library-mod="${REINSTALLED_MOD}"]`;
const neighbor = `[data-library-mod="${NUKE_LOAD_ORDER[1]}"]`;
const revealCard = () => reveal($(`[data-grid-key="${REINSTALLED_MOD}"]`));

const scrollPastCard = async () => {
  await browser.execute(() => {
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
  });
  await reveal($(`[data-grid-key="${NUKE_LOAD_ORDER.at(-1)}"]`));
  await expect($(neighbor)).not.toExist();
  await expect($(card)).toExist();
};

const reviewPlan = async () => {
  await openMenu($('button[aria-label="More actions"]'));
  await $(nukeMenuItem).click();
  const dialog = await $('[role="dialog"]');
  await dialog.waitForDisplayed();
  await dialog.$("button=Continue").click();
  await expect(dialog.$("button=Nuke it")).toBeDisplayed();
  return dialog;
};

describe("Nuke & Reinstall keeps the player's choices", () => {
  it("keeps the original-files choice and the load-order position", async () => {
    const runtime = await startApplication();
    const world = runtime.roots.world;
    await navigate("mods");
    await navigate("my-mods");

    await step(
      "require a fresh review after a Store visit on the same profile",
      async () => {
        await reviewPlan();
        await browser.back();
        await expect($("h1=Mods Store")).toBeDisplayed();
        await waitForOverlaysClosed();
        await navigate("my-mods");
        const dialog = $('[role="dialog"]');
        await expect(dialog.$("button=Continue")).toBeDisplayed();
        await expect(dialog.$("button=Nuke it")).not.toExist();
        await dialog.$("button=Cancel").click();
        await waitForOverlaysClosed();
      },
    );

    await step(
      "discard a pending confirmation after switching profiles in the Store",
      async () => {
        await reviewPlan();
        await browser.back();
        await expect($("h1=Mods Store")).toBeDisplayed();
        await expect($("button=Nuke it")).not.toBeDisplayed();
        await activateProfile("Default Profile");
        await navigate("my-mods");
        await expect($("h1=Mods Library")).toBeDisplayed();
        await expect($("button=Nuke it")).not.toBeDisplayed();
        await activateProfile(CHOICES.name);
        await expect($("button=Nuke it")).not.toBeDisplayed();
      },
    );

    await step(
      "block Nuke & Reinstall while a profile switch is pending",
      async () => {
        await waitForOverlaysClosed();
        const activeProfile = $('button[aria-label="Active Profile"]');
        await activeProfile.click();
        const toggle = $(
          '[role="switch"][aria-label="Activate Default Profile profile"]',
        );
        await toggle.waitForClickable();
        await holdNextIpcReply("switch_profile", null);
        try {
          await toggle.click();
          await browser.waitUntil(ipcReplyHeld);
          await browser.keys("Escape");
          await waitForOverlaysClosed();
          await expect($(card)).toExist();
          await openMenu($('button[aria-label="More actions"]'));
          await expect($(nukeMenuItem)).toHaveAttribute(
            "aria-disabled",
            "true",
          );
          await browser.keys("Escape");
          await waitForOverlaysClosed();
        } finally {
          await releaseHeldIpcReply();
        }
        await expect(activeProfile).toHaveText(
          expect.stringContaining("Default Profile"),
        );
        await activateProfile(CHOICES.name);
      },
    );

    await step("fix the mod, then choose its original files", async () => {
      await waitForStatus(CHOICES.folder, REINSTALLED_MOD, "fixable");
      await fixAllInDialog();
      await waitForStatus(CHOICES.folder, REINSTALLED_MOD, "fixed");
      await browser.keys("Escape");
      await waitForOverlaysClosed();
      await openModPage();
      const alert = await $('[data-testid="mod-health-alert"]');
      await alert.waitForDisplayed();
      const original = await alert.$("button=Use original files");
      await reveal(original);
      await original.waitForClickable();
      await original.click();
      await waitForStatus(CHOICES.folder, REINSTALLED_MOD, "originalFiles");
    });
    const before = await settle(world, expected);

    const summary = await step("Nuke & Reinstall", async () => {
      await navigate("my-mods");
      const dialog = await reviewPlan();
      await dialog.$("button=Nuke it").click();
      const restored = await dialog.$("p*=mods restored");
      await restored.waitForDisplayed({ timeout: 30_000 });
      const text = await restored.getText();
      await browser.keys("Escape");
      await waitForOverlaysClosed();
      await reinstalled(world);
      return text;
    });
    const afterNuke = await settle(world, expected);
    const alert = await alertStatus();

    await writeFile(
      path.join(world, "artifacts", "nuke-keeps-choices.json"),
      JSON.stringify({ before, summary, afterNuke, alert }, null, 2),
    );

    assert.deepEqual(before, expected);
    assert.equal(summary, "1 of 1 mods restored.");
    assert.deepEqual(afterNuke, expected);
    assert.equal(alert, "originalFiles");

    await step(
      "keep file choices through Escape, Back and the Settings shortcut",
      async () => {
        await navigate("mods");
        await navigate("my-mods");
        const dialog = await reviewPlan();
        await dialog.$("button=Nuke it").click();
        const chooseFiles = dialog.$("button=Choose files");
        await chooseFiles.waitForClickable({ timeout: 30_000 });
        await holdNextIpcReply("get_profile_vpk_snapshot", CHOICES.folder);
        try {
          await chooseFiles.click();
          await browser.waitUntil(ipcReplyHeld);
          await expect(fileSelector()).not.toExist();
          await expect(dialog.$("button=Close")).toBeDisabled();
          await browser.keys("Escape");
          await expect(dialog).toHaveAttribute("data-state", "open");
          await browser.back();
          await expect($("h1=Mods Store")).toBeDisplayed();
          await expect(dialog).toHaveAttribute("data-state", "open");
          await browser.keys(["Control", ","]);
          await browser.waitUntil(
            async () =>
              (await browser.execute(() => window.location.pathname)) ===
              "/settings",
          );
          await expect(dialog).toHaveAttribute("data-state", "open");
        } finally {
          await releaseHeldIpcReply();
        }
        await expect(
          fileSelector().$("button=Install Selected"),
        ).toBeDisplayed();
        await expect(dialog.$("button=Close")).toBeDisabled();
        await fileSelector().$("button=Cancel").click();
        await waitForOverlaysClosed();
        await reinstalled(world, false);
        await navigate("my-mods");
        await expect($("h1=Mods Library")).toBeDisplayed();
        await expect($('[role="dialog"]')).not.toExist();
      },
    );

    const disabledMod = await step(
      "keep a pending file choice when the card scrolls away",
      async () => {
        const toggle = `${card} [role="switch"]`;
        await revealCard();
        await $(toggle).waitForClickable();
        await expect($(neighbor)).toExist();
        await holdNextIpcReply("get_profile_vpk_snapshot", CHOICES.folder);
        try {
          await $(toggle).click();
          await browser.waitUntil(ipcReplyHeld);
          await scrollPastCard();
        } finally {
          await releaseHeldIpcReply();
        }
        await fileSelector().waitForDisplayed();
        await fileSelector().$("button=Cancel").click();
        await waitForOverlaysClosed();
        await revealCard();
        await expect($(toggle)).toHaveAttribute("aria-checked", "false");
        return reinstalled(world, false);
      },
    );

    await step(
      "keep Reinstall disabled across a scroll during purge",
      async () => {
        const downloadedAt = disabledMod.mod?.downloadedAt;
        assert(downloadedAt);
        const reinstall = '[role="menuitem"]=Reinstall';
        await expect($(neighbor)).toExist();
        await $(card).click({ button: "right" });
        await $(reinstall).click();
        const confirm = $('[role="alertdialog"]').$("button=Reinstall");
        await confirm.waitForClickable();
        await holdNextIpcReply("purge_mod", CHOICES.folder);
        try {
          await confirm.click();
          await browser.waitUntil(ipcReplyHeld);
          await waitForOverlaysClosed();
          await scrollPastCard();
          await revealCard();
          await $(card).click({ button: "right" });
          await expect($(reinstall)).toHaveAttribute("aria-disabled", "true");
          await browser.keys("Escape");
          await waitForOverlaysClosed();
        } finally {
          await releaseHeldIpcReply();
        }
        await reinstalled(world, false, new Date(downloadedAt));
      },
    );

    await closeApplication(world, runtime.processId);
  });
});
