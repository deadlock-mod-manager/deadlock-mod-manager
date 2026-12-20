import { isDeepStrictEqual } from "node:util";
import { $, $$, browser, expect } from "@wdio/globals";
import { z } from "zod";
import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import { step } from "../support/evidence";
import { startFakeGame, stopFakeGame } from "../support/fake-game";
import { heroSkinMods } from "../support/hero-skins-fixtures";
import { observeUntil } from "../support/observations";
import { ALPHA } from "../support/profile-fixtures";
import { openSettings, readSettings } from "../support/settings-actions";
import {
  captureView,
  navigate,
  reveal,
  waitForOverlaysClosed,
} from "../support/ui";

const CONFLICT = "skins on at once";
const swapSwitch = "#toggle-squads-hot-swap";
const settingsGear = 'button[aria-label="Next-match settings"]';
const poolMenu = 'button[aria-label="Manage shuffle pools for all heroes"]';

const heroRow = (hero: string) =>
  $(`//button[.//span[normalize-space()="${hero}"]]`);

const expectSubtitle = (hero: string, subtitle: string) =>
  step(`${hero} reads ${subtitle}`, async () => {
    const header = await $(`//header[.//h2[normalize-space()="${hero}"]]`);
    await expect(header).toHaveText(expect.stringContaining(subtitle));
    if (subtitle !== CONFLICT)
      await expect(header).not.toHaveText(expect.stringContaining(CONFLICT));
  });

const openHero = (hero: string) =>
  step(`open ${hero}`, async () => {
    const row = await heroRow(hero);
    await reveal(row);
    await row.click();
    await expect($(`h2=${hero}`)).toBeDisplayed();
  });

const card = (name: string) =>
  $(`//*[@role="button" and .//div[normalize-space()="${name}"]]`);

/** The grid selects exactly one card, even when the game still shows another. */
const expectOnlyActive = (name: string) =>
  step(`only ${name} is active`, async () => {
    await expect(card(name)).toHaveAttribute("aria-pressed", "true");
    await browser.waitUntil(
      async () =>
        (await $$('[role="button"][aria-pressed="true"]').length) === 1,
      { timeoutMsg: `Expected ${name} to be the only active card` },
    );
  });

const readStatuses = async (world: string) =>
  Object.fromEntries(
    z
      .array(z.object({ remoteId: z.string(), status: z.string() }))
      .parse((await readSettings(world)).localMods)
      .map((mod) => [mod.remoteId, mod.status]),
  );

const verifyRandomizerMenu = (world: string) =>
  step(
    "edit all heroes' shuffle pools without turning on the randomizer",
    async () => {
      const randomizer = await $("#skin-randomizer");
      await expect(randomizer).toHaveAttribute("aria-checked", "false");
      const choose = async (
        label: string,
        skins: Record<string, boolean>,
        defaults: Record<string, boolean>,
      ) => {
        await $(poolMenu).click();
        await browser.keys("ArrowDown");
        await $(
          `//*[@role="menuitem" and normalize-space()="${label}"]`,
        ).click();
        await waitForOverlaysClosed();
        await observeUntil(
          label,
          async () => {
            const state = await readSettings(world);
            return {
              skins: state.randomizerSkins,
              defaults: state.randomizerDefaultHeroes,
            };
          },
          (saved) => isDeepStrictEqual(saved, { skins, defaults }),
        );
      };
      // Only Haze has two skins to shuffle without Default.
      const { hazeOne, hazeTwo } = heroSkinMods;
      const haze = { [hazeOne.id]: true, [hazeTwo.id]: true };
      await choose("Select all skins on every hero", haze, {});
      await choose("Include the default skin for every hero", haze, {
        Haze: true,
        "Grey Talon": true,
      });
      await choose("Exclude the default skin for every hero", haze, {});
      await choose("Clear the whole selection", {}, {});
      await expect(randomizer).toHaveAttribute("aria-checked", "false");
      await expect($("h2=Haze")).toBeDisplayed();
    },
  );

const verifyLiveGrid = async (world: string) => {
  const { hazeOne } = heroSkinMods;
  const game = await startFakeGame(world);
  try {
    await step(
      "the regular Haze grid shows the running game's mounted skin",
      async () => {
        await $(`[role="status"] [title="${hazeOne.name}"]`).waitForDisplayed({
          timeout: 15_000,
        });
        await expect(card("Default")).toHaveAttribute("aria-disabled", "false");
        await expect(card(hazeOne.name)).toHaveText(
          expect.stringContaining("Now"),
        );
        await expect($('[role="dialog"]')).not.toBeDisplayed();
      },
    );
    await step(
      "without a console log, Default stays queued and the mounted skin stays on",
      async () => {
        await card("Default").click();
        await expect(card("Default")).toHaveText(
          expect.stringContaining("Saved"),
        );
        await expect(card(hazeOne.name)).toHaveText(
          expect.stringContaining("Now"),
        );
        await expect($('[role="status"] [title="Default"]')).toBeDisplayed();
        await expect($("p*=-condebug")).toBeDisplayed();
        const saved = z.tuple([
          z.object({
            profileId: z.literal(ALPHA.id),
            heroKey: z.literal("Haze"),
            remoteId: z.null(),
          }),
        ]);
        await observeUntil(
          "Default is queued for the active profile",
          async () => (await readSettings(world)).ownSkinPicks,
          (picks) => saved.safeParse(picks).success,
        );
        await captureView(world, "hero-skins-live.png");
      },
    );
    await step(
      "Undo clears the queued change before the game closes",
      async () => {
        await $("button=Undo").click();
        await expect($("button=Undo")).not.toBeDisplayed();
        await expectOnlyActive(hazeOne.name);
        await observeUntil(
          "No pending skin picks remain",
          async () => (await readSettings(world)).ownSkinPicks,
          (picks) => Array.isArray(picks) && picks.length === 0,
        );
      },
    );
  } finally {
    await stopFakeGame(game);
  }
  await card(hazeOne.name)
    .$("span=Equipped")
    .waitForDisplayed({ timeout: 15_000 });
  await expectOnlyActive(hazeOne.name);
};

describe("hero skin active state", () => {
  it("resolves skin conflicts and manages next-match settings from Hero Skins without Squads", async () => {
    const runtime = await startApplication();
    const world = runtime.roots.world;
    const { talon, hazeOne, hazeTwo, voice } = heroSkinMods;
    await navigate("skins");

    // Choosing a hero can dismiss the session's only hint.
    if (process.platform === "win32") {
      await step(
        "the hint points at the swap switch without opting in",
        async () => {
          await expect($(`[data-feature-hint] ${swapSwitch}`)).toExist();
          await expect($('[role="dialog"]')).toHaveText(
            expect.stringContaining("Squads off"),
          );
          await expect($("[data-sonner-toast]")).not.toBeDisplayed();
          await captureView(world, "hero-skins-hint.png");
          const url = await browser.getUrl();
          await $("button=Show me").click();
          await expect($(swapSwitch)).toBeFocused();
          await expect(browser).toHaveUrl(url);
          await expect($(swapSwitch)).toHaveAttribute("aria-checked", "false");
          await observeUntil(
            "The hint is marked used and next-match changes are still off",
            () => readSettings(world),
            (state) =>
              state.hotSwapEnabled === false &&
              z
                .object({ used: z.object({ wardrobe: z.literal(true) }) })
                .safeParse(state.featureHints).success,
          );
          await browser.keys("Escape");
          await waitForOverlaysClosed();
        },
      );
    }

    // One skin installed from two archives is still one skin (#686).
    await openHero("Grey Talon");
    await expectSubtitle("Grey Talon", talon.name);
    await expectOnlyActive(talon.name);

    // Two separate skins on one hero is the conflict the warning is for.
    await openHero("Haze");
    await expectSubtitle("Haze", CONFLICT);
    await (await card(hazeOne.name)).click();
    await observeUntil(
      "Picking one Haze skin switched the other off",
      () => readStatuses(world),
      (statuses) =>
        statuses[hazeOne.id] === "installed" &&
        statuses[hazeTwo.id] !== "installed",
    );
    await expectOnlyActive(hazeOne.name);
    await expectSubtitle("Haze", hazeOne.name);
    await verifyRandomizerMenu(world);

    if (process.platform !== "win32") {
      await expect($(swapSwitch)).not.toExist();
      await captureView(world, "hero-skins.png");
      await openHero(voice.hero);
      await closeApplication(world, runtime.processId);
      return;
    }

    await step(
      "local swaps require confirmation and leave sharing off",
      async () => {
        await expect($(settingsGear)).not.toExist();
        const toggle = await $(swapSwitch);
        await expect(toggle).toHaveAttribute("aria-checked", "false");
        await toggle.click();
        const warning = $(
          '//div[@role="alertdialog" and .//button[normalize-space()="Turn on"]]',
        );
        await expect(warning).toHaveText(
          expect.stringContaining("private matches"),
        );
        await captureView(world, "hero-skins-warning.png");
        await browser.keys("Escape");
        await expect(warning).not.toExist();
        await expect(toggle).toHaveAttribute("aria-checked", "false");
        await toggle.click();
        await $("button=Turn on").click();
        await expect(warning).not.toExist();
        await expect(toggle).toHaveAttribute("aria-checked", "true");
        await expect(browser).toHaveUrl(
          expect.stringContaining("/skins?hero=Haze"),
        );
        await $(settingsGear).click();
        const pause = await $("#toggle-squads-hot-swap-matchmaking-guard");
        await expect(pause).toHaveAttribute("aria-checked", "true");
        await expect($("#toggle-squads-icon-hud")).toHaveAttribute(
          "aria-checked",
          "false",
        );
        await captureView(world, "hero-skins-settings.png");
        await observeUntil(
          "Local swaps persisted independently of Squads",
          () => readSettings(world),
          (state) =>
            state.hotSwapEnabled === true &&
            z
              .object({ squads: z.literal(false) })
              .safeParse(state.experimentalFeatures).success,
        );
        await browser.keys("Escape");
        await waitForOverlaysClosed();
        await expect($("h2=Haze")).toBeDisplayed();
      },
    );
    await step(
      "the shortcut returns to Hero Skins without a second picker",
      async () => {
        await openSettings("mods");
        await expect($("#toggle-squads-hot-swap")).toHaveAttribute(
          "aria-checked",
          "true",
        );
        await browser.keys(["Control", "Shift", "w"]);
        await expect(browser).toHaveUrl(expect.stringContaining("/skins"));
        await expect($("#hero-skins-search")).toBeDisplayed();
        await expect($('[role="dialog"]')).not.toBeDisplayed();
      },
    );
    await openHero("Haze");
    await expectOnlyActive(hazeOne.name);
    await step(
      "the shortcut focuses search without resetting the selected hero",
      async () => {
        await browser.keys(["Control", "Shift", "w"]);
        await expect($("#hero-skins-search")).toBeFocused();
        await expect($("h2=Haze")).toBeDisplayed();
        await expect($('[role="dialog"]')).not.toBeDisplayed();
        await captureView(world, "hero-skins.png");
      },
    );
    await verifyLiveGrid(world);
    await step(
      "Default still applies immediately in the regular grid with the game closed",
      async () => {
        const defaultLook = await card("Default");
        await expect(defaultLook).toHaveAttribute("aria-disabled", "false");
        await defaultLook.click();
        await observeUntil(
          "Default took the worn skin off",
          () => readStatuses(world),
          (statuses) => statuses[hazeOne.id] === "downloaded",
        );
        await expectOnlyActive("Default");
      },
    );
    await openHero(voice.hero);
    await step(
      "the gear opens in place even for a hero with only voice mods",
      async () => {
        await expect($(swapSwitch)).toHaveAttribute("aria-checked", "true");
        await $(settingsGear).click();
        await expect(
          $("#toggle-squads-hot-swap-matchmaking-guard"),
        ).toBeDisplayed();
        await browser.keys("Escape");
        await waitForOverlaysClosed();
        await expect($(settingsGear)).toBeFocused();
        await expect($(`h2=${voice.hero}`)).toBeDisplayed();
      },
    );
    await closeApplication(world, runtime.processId);
  });
});
