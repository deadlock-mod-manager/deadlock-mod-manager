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
  selectedHero,
  waitForOverlaysClosed,
} from "../support/ui";

const CONFLICT = "skins on at once";
const swapSwitch = "#toggle-squads-hot-swap";
const settingsButton =
  '//button[@aria-haspopup="dialog" and contains(normalize-space(), "Settings")]';
const addAllSkins = "#skin-randomizer-add-skins";
const addDefaultSkins = "#skin-randomizer-add-defaults";
const clearAllPicks = "#skin-randomizer-clear";

const heroRow = (hero: string) =>
  $(`//button[.//span[normalize-space()="${hero}"]]`);

const openSkinSettings = async () => {
  await $(settingsButton).click();
  await expect(
    $('[role="dialog"][aria-label="Skin settings"]'),
  ).toBeDisplayed();
};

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
    await expect(selectedHero(hero)).toBeDisplayed();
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

const verifyRandomizerSettings = (world: string) =>
  step(
    "bulk actions add to every hero's picks and only a confirmed clear empties them",
    async () => {
      await openSkinSettings();
      const randomizer = await $("#skin-randomizer");
      await expect(randomizer).toHaveAttribute("aria-checked", "false");
      await expect($(addAllSkins)).not.toExist();
      await randomizer.click();
      const { hazeOne, hazeTwo } = heroSkinMods;
      const readPools = async () => {
        const state = await readSettings(world);
        return {
          skins: state.randomizerSkins,
          defaults: state.randomizerDefaultHeroes,
        };
      };
      await $(addAllSkins).click();
      const { skins } = await observeUntil(
        "Every shuffleable skin joined its hero's picks",
        readPools,
        (saved) =>
          z
            .object({
              [hazeOne.id]: z.literal(true),
              [hazeTwo.id]: z.literal(true),
            })
            .safeParse(saved.skins).success,
      );
      await expect($(addAllSkins)).toBeDisabled();
      await $(addDefaultSkins).click();
      await observeUntil(
        "Default skins joined without dropping any skin",
        readPools,
        (saved) =>
          isDeepStrictEqual(saved, {
            skins,
            defaults: { Haze: true, "Grey Talon": true },
          }),
      );
      await $(clearAllPicks).click();
      const confirmation = await $('[role="alertdialog"]');
      await expect(confirmation).toBeDisplayed();
      await confirmation.$('//button[normalize-space()="Cancel"]').click();
      await expect(confirmation).not.toBeDisplayed();
      await expect(await readPools()).toEqual({
        skins,
        defaults: { Haze: true, "Grey Talon": true },
      });
      await $(clearAllPicks).click();
      await $('[role="alertdialog"]')
        .$('//button[normalize-space()="Clear pools"]')
        .click();
      await observeUntil("Every pick was cleared", readPools, (saved) =>
        isDeepStrictEqual(saved, { skins: {}, defaults: {} }),
      );
      await randomizer.click();
      await expect(randomizer).toHaveAttribute("aria-checked", "false");
      await browser.keys("Escape");
      await waitForOverlaysClosed();
      await expect(selectedHero("Haze")).toBeDisplayed();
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
        "the hint points at skin settings without opting in",
        async () => {
          await expect(
            $("[data-feature-hint]").$("button*=Settings"),
          ).toExist();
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
    await verifyRandomizerSettings(world);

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
        await openSkinSettings();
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
        await expect(selectedHero("Haze")).toBeDisplayed();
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
        await expect(selectedHero("Haze")).toBeDisplayed();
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
      "skin settings open in place even for a hero with only voice mods",
      async () => {
        await openSkinSettings();
        await expect($(swapSwitch)).toHaveAttribute("aria-checked", "true");
        await expect(
          $("#toggle-squads-hot-swap-matchmaking-guard"),
        ).toBeDisplayed();
        await browser.keys("Escape");
        await waitForOverlaysClosed();
        await expect($(settingsButton)).toBeFocused();
        await expect(selectedHero(voice.hero)).toBeDisplayed();
      },
    );
    await closeApplication(world, runtime.processId);
  });
});
