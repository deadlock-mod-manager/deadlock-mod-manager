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

const swapSwitch = "#toggle-squads-hot-swap";
const swapButton =
  '//button[@aria-haspopup="dialog" and contains(normalize-space(), "Swap between matches")]';

const openSwapSettings = async () => {
  await $(swapButton).click();
  await expect(
    $('[role="dialog"][aria-label="Swap between matches"]'),
  ).toBeDisplayed();
};

const expectLine = (hero: string, line: string) =>
  step(`${hero} reads ${line}`, async () => {
    await expect($(`//header[.//h1[normalize-space()="${hero}"]]`)).toHaveText(
      expect.stringContaining(line),
    );
  });

const goToHeroes = async () => {
  const back = await $("a=All heroes");
  if (await back.isExisting()) await back.click();
  await $('[role="tab"]*=Heroes').click();
  await $("#hero-skins-search").waitForDisplayed();
};

const openHero = (hero: string) =>
  step(`open ${hero}`, async () => {
    await goToHeroes();
    const tile = await $(`//main//a[.//span[normalize-space()="${hero}"]]`);
    await reveal(tile);
    await tile.click();
    await expect(selectedHero(hero)).toBeDisplayed();
  });

const card = (name: string) => $(`//article[button[@aria-label="${name}"]]`);
const skin = (name: string) => $(`//article/button[@aria-label="${name}"]`);
const rowSwitch = (hero: string) => $(`[aria-label="Shuffle ${hero}"]`);

/** The grid selects exactly one card, even when the game still shows another. */
const expectOnlyActive = (name: string) =>
  step(`only ${name} is active`, async () => {
    await expect(skin(name)).toHaveAttribute("aria-pressed", "true");
    await browser.waitUntil(
      async () =>
        (await $$('article > button[aria-pressed="true"]').length) === 1,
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

const readShuffle = async (world: string) => {
  const state = await readSettings(world);
  return {
    running: state.skinRandomizerEnabled,
    heroes: state.shuffleHeroes,
    skins: state.randomizerSkins,
    defaults: state.randomizerDefaultHeroes,
  };
};

const verifyShuffle = async (world: string) => {
  const { talon, hazeOne, hazeTwo } = heroSkinMods;
  const everything = {
    running: true,
    heroes: { Haze: true, "Grey Talon": true },
    skins: { [talon.id]: true, [hazeOne.id]: true, [hazeTwo.id]: true },
    defaults: { Haze: true, "Grey Talon": true },
  };
  const expectShuffle = (label: string, expected: object) =>
    observeUntil(
      label,
      () => readShuffle(world),
      (saved) => isDeepStrictEqual(saved, expected),
    );
  const before = await readShuffle(world);

  await step("Shuffle all heroes can be undone", async () => {
    await goToHeroes();
    await $('[role="tab"]*=Shuffle').click();
    await expect(
      $("h2=Give heroes a random skin each modded launch"),
    ).toBeDisplayed();
    await captureView(world, "shuffle-first-time.png");
    await $("button=Shuffle all heroes").click();
    await expectShuffle("Every hero with skins joined Shuffle", everything);
    await expect(rowSwitch("Haze")).toHaveAttribute("aria-checked", "true");
    await captureView(world, "shuffle-all.png");
    await $("button=Undo").click();
    await expectShuffle("Undo brought the earlier setup back", before);
    await expect(rowSwitch("Haze")).toHaveAttribute("aria-checked", "false");
  });

  await step("a hero's ticks outlast a trip to My skins", async () => {
    await rowSwitch("Haze").click();
    await captureView(world, "shuffle-tab.png");
    await $('a[href$="hero=Haze"]').click();
    await skin(hazeTwo.name).click();
    await expect(skin(hazeTwo.name)).toHaveAttribute("aria-checked", "false");
    await captureView(world, "shuffle-hero.png");
    await skin("Default").click();
    await expect($("span=Tick 1 more skin")).toBeDisplayed();
    await captureView(world, "shuffle-needs-more.png");
    await skin("Default").click();
    await $("button=My skins").click();
    await expectLine("Haze", `Wearing ${hazeOne.name}`);
    await $("button=Shuffle").click();
    await expect(skin(hazeOne.name)).toHaveAttribute("aria-checked", "true");
    await expect(skin(hazeTwo.name)).toHaveAttribute("aria-checked", "false");
  });

  await step("Pause keeps the setup and Clear all empties it", async () => {
    await goToHeroes();
    await $('[role="tab"]*=Shuffle').click();
    const setup = await readShuffle(world);
    await $("button=Pause").click();
    await expectShuffle("Paused with the same ticks", {
      ...setup,
      running: false,
    });
    await captureView(world, "shuffle-paused.png");
    await $("button=Resume").click();
    await expectShuffle("Resumed", setup);
    await $('[aria-label="More Shuffle actions"]').click();
    await $('[role="menuitem"]=Clear all').click();
    const confirmation = await $('[role="alertdialog"]');
    await confirmation.$("button=Cancel").click();
    await expect(confirmation).not.toBeDisplayed();
    await expectShuffle("Cancel cleared nothing", setup);
    await $('[aria-label="More Shuffle actions"]').click();
    await $('[role="menuitem"]=Clear all').click();
    await $('[role="alertdialog"]').$("button=Clear all").click();
    await expectShuffle("Every hero left Shuffle", {
      running: true,
      heroes: {},
      skins: {},
      defaults: {},
    });
  });
};

const verifyLiveGrid = async (world: string) => {
  const { hazeOne } = heroSkinMods;
  const game = await startFakeGame(world);
  try {
    await step(
      "the regular Haze grid shows the running game's mounted skin",
      async () => {
        await $("span=Pick the skin for your next match").waitForDisplayed({
          timeout: 15_000,
        });
        await expect(skin("Default")).not.toHaveAttribute("aria-disabled");
        await expect(card(hazeOne.name)).toHaveText(
          expect.stringContaining("Now"),
        );
        await expect($('[role="dialog"]')).not.toBeDisplayed();
      },
    );
    await step(
      "without a console log, Default stays queued and the mounted skin stays on",
      async () => {
        await skin("Default").click();
        await expect(card("Default")).toHaveText(
          expect.stringContaining("Saved"),
        );
        await expect(card(hazeOne.name)).toHaveText(
          expect.stringContaining("Now"),
        );
        await expectLine("Haze", "Saved for later: Default");
        await expect($("span*=-condebug")).toBeDisplayed();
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
  it("manages skins, Shuffle and next-match settings from Hero Skins without Squads", async () => {
    const runtime = await startApplication();
    const world = runtime.roots.world;
    const { talon, hazeOne, hazeTwo, voice } = heroSkinMods;
    await navigate("skins");
    await captureView(world, "heroes.png");

    // Choosing a hero can dismiss the session's only hint.
    if (process.platform === "win32") {
      await step(
        "the hint points at swap settings without opting in",
        async () => {
          await expect(
            $("[data-feature-hint]").$("button*=Swap between matches"),
          ).toExist();
          await expect($('[role="dialog"]')).toHaveText(
            expect.stringContaining("Squads off"),
          );
          await $("button=Show me").click();
          await expect($(swapSwitch)).toBeFocused();
          await expect($(swapSwitch)).toHaveAttribute("aria-checked", "false");
          await captureView(world, "swap-settings.png");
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
    await expectLine("Grey Talon", `Wearing ${talon.name}`);
    await expectOnlyActive(talon.name);

    await openHero("Haze");
    await step("two skins on one hero are not a mistake", async () => {
      await expectLine("Haze", "Wearing 2 skins");
      await expect($("span=These skins change the same files")).toBeDisplayed();
      await captureView(world, "two-skins.png");
      await skin(hazeTwo.name).click();
      await observeUntil(
        "A click on a worn skin took only that one off",
        () => readStatuses(world),
        (statuses) =>
          statuses[hazeOne.id] === "installed" &&
          statuses[hazeTwo.id] === "downloaded",
      );
      await expectOnlyActive(hazeOne.name);
    });
    await step(
      "a skin that shares files asks before it replaces one",
      async () => {
        const answer = async (action: string) => {
          await skin(hazeTwo.name).click();
          const dialog = await $('[role="alertdialog"]');
          await dialog.waitForDisplayed();
          await captureView(world, "conflict-dialog.png");
          await dialog.$(`button=${action}`).click();
          await waitForOverlaysClosed();
        };
        await answer("Cancel");
        await expectOnlyActive(hazeOne.name);
        await answer("Swap mods");
        await expectOnlyActive(hazeTwo.name);
        await skin(hazeOne.name).click();
        await $('[role="alertdialog"]').$("button=Swap mods").click();
        await expectOnlyActive(hazeOne.name);
        await expectLine("Haze", `Wearing ${hazeOne.name}`);
      },
    );
    await verifyShuffle(world);

    if (process.platform !== "win32") {
      await goToHeroes();
      await expect($(swapButton)).not.toExist();
      await openHero(voice.hero);
      await closeApplication(world, runtime.processId);
      return;
    }

    await step(
      "local swaps require confirmation and leave sharing off",
      async () => {
        await goToHeroes();
        await openSwapSettings();
        const toggle = await $(swapSwitch);
        await expect(toggle).toHaveAttribute("aria-checked", "false");
        await toggle.click();
        const warning = $(
          '//div[@role="alertdialog" and .//button[normalize-space()="Turn on"]]',
        );
        await expect(warning).toHaveText(
          expect.stringContaining("private matches"),
        );
        await browser.keys("Escape");
        await expect(warning).not.toExist();
        await expect(toggle).toHaveAttribute("aria-checked", "false");
        await toggle.click();
        await $("button=Turn on").click();
        await expect(warning).not.toExist();
        await expect(toggle).toHaveAttribute("aria-checked", "true");
        const pause = await $("#toggle-squads-hot-swap-matchmaking-guard");
        await expect(pause).toHaveAttribute("aria-checked", "true");
        await expect($("#toggle-squads-icon-hud")).toHaveAttribute(
          "aria-checked",
          "false",
        );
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
      },
    );
    await step(
      "the shortcut opens the heroes with search focused",
      async () => {
        await openSettings("mods");
        await expect($("#toggle-squads-hot-swap")).toHaveAttribute(
          "aria-checked",
          "true",
        );
        await browser.keys(["Control", "Shift", "w"]);
        await expect($("#hero-skins-search")).toBeFocused();
        await openHero("Haze");
        await browser.keys(["Control", "Shift", "w"]);
        await expect($("#hero-skins-search")).toBeFocused();
        await expect($('[role="dialog"]')).not.toBeDisplayed();
      },
    );
    await openHero("Haze");
    await expectOnlyActive(hazeOne.name);
    await verifyLiveGrid(world);
    await step(
      "Default still applies immediately with the game closed",
      async () => {
        await expect(skin("Default")).not.toHaveAttribute("aria-disabled");
        await skin("Default").click();
        await observeUntil(
          "Default took the worn skin off",
          () => readStatuses(world),
          (statuses) => statuses[hazeOne.id] === "downloaded",
        );
        await expectOnlyActive("Default");
      },
    );
    await openHero(voice.hero);
    await expect($("button=Shuffle")).toBeDisabled();
    await captureView(world, "no-skins.png");
    await closeApplication(world, runtime.processId);
  });
});
