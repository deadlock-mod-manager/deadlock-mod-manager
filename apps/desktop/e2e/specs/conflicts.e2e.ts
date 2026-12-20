import {
  createGroup,
  expectMembership,
  moveSelected,
  selectMods,
} from "../support/library-groups-actions";
import { CONFLICTS } from "../support/conflict-fixtures";
import { $, $$, browser, expect } from "@wdio/globals";
import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import {
  CONFLICT_MODS,
  HAT_JACKET,
  HAT_PANTS,
  PANTS_TEXTURE,
} from "../support/conflict-fixtures";
import { assertConflictDisk, pairKey } from "../support/conflict-oracle";
import { step } from "../support/evidence";
import { navigate } from "../support/ui";

// A closed Radix menu or dialog can leave body pointer-events disabled,
// which blocks every click without showing anything on screen.
const expectBodyUnlocked = (after: string) =>
  browser.waitUntil(
    async () =>
      (await browser.execute(() => document.body.style.pointerEvents)) !==
      "none",
    {
      timeout: 3000,
      timeoutMsg: `Body pointer-events stayed disabled after ${after}`,
    },
  );

type ShownGroup = { providers: string; severity: string };

/** Providers are listed in load order, so this also asserts who is used in game. */
const shown = (severity: string, ...providers: string[]): ShownGroup => ({
  providers: providers.join(","),
  severity,
});

const group = (...providers: string[]) =>
  $(`[data-testid="conflict-group"][data-providers="${providers.join(",")}"]`);

const byProviders = (a: ShownGroup, b: ShownGroup) =>
  a.providers.localeCompare(b.providers);

// One script reads every row, so a row React removes mid-read cannot fail the poll.
const readGroups = async (): Promise<ShownGroup[]> =>
  (
    await browser.execute(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-testid="conflict-group"]',
        ),
        (row) => ({
          providers: row.dataset.providers ?? "",
          severity: row.dataset.severity ?? "",
        }),
      ),
    )
  ).toSorted(byProviders);

const expectGroups = (expected: ShownGroup[]) =>
  browser.waitUntil(
    async () =>
      JSON.stringify(await readGroups()) ===
      JSON.stringify(expected.toSorted(byProviders)),
    { timeoutMsg: `Conflicts never matched ${JSON.stringify(expected)}` },
  );

const openConflictsTab = () =>
  step("open conflicts tab", async () => {
    const tab = await $(
      '//*[@role="tab" and contains(normalize-space(), "Conflicts")]',
    );
    await tab.waitForClickable();
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
  });

const sharedFiles = async (...providers: string[]) => {
  const row = await group(...providers);
  const toggle = await row.$('[data-testid="conflict-files-toggle"]');
  await toggle.click();
  const files = await row
    .$$('[data-testid="conflict-file"]')
    .map((file) => file.getAttribute("data-path"));
  await toggle.click();
  return files;
};

const RESOLVED = [HAT_PANTS, HAT_JACKET, PANTS_TEXTURE];
const PANTS_MATERIAL = "materials/outfit/pants.vmat_c";
const PANTS_COLOR = "materials/outfit/pants_color.vtex_c";

const expectSharedFiles = (providers: string[], expected: string[]) =>
  browser.waitUntil(
    async () =>
      JSON.stringify(await sharedFiles(...providers)) ===
      JSON.stringify(expected),
    {
      timeoutMsg: `${providers.join(",")} never shared ${JSON.stringify(expected)}`,
    },
  );

/** The per-file ignore button only shows while its row is hovered. */
const ignoreFile = async (providers: string[], filePath: string) => {
  const row = await group(...providers);
  const toggle = await row.$('[data-testid="conflict-files-toggle"]');
  await toggle.click();
  const file = await row.$(
    `[data-testid="conflict-file"][data-path="${filePath}"]`,
  );
  await file.moveTo();
  await file.$('button[aria-label="Ignore this file for these mods"]').click();
  await toggle.click();
};

describe("mod conflicts", () => {
  it("detects, resolves, and ignores conflicts across process restart", async () => {
    const runtime = await startApplication();
    const world = runtime.roots.world;
    await navigate("my-mods");

    if (process.env.DMM_E2E_PHASE === "resolve") {
      await createGroup("Outfits");
      await expectBodyUnlocked("creating a group");
      await selectMods([HAT_JACKET, HAT_PANTS]);
      await moveSelected("Outfits");
      await expectBodyUnlocked("moving mods to a group");
      await $('button[aria-label="Done selecting"]').click();
      await expectBodyUnlocked("leaving selection");
      await assertConflictDisk(world, "initial-state", CONFLICT_MODS, null);

      await step(
        "cancel disabling all mods without reporting success",
        async () => {
          const menu = $('button[aria-label="More actions"]');
          await menu.click();
          await browser.keys("ArrowDown");
          await $(
            '//*[@role="menuitem" and normalize-space()="Disable all mods"]',
          ).click();
          const dialog = $('[role="alertdialog"]');
          await dialog.waitForDisplayed();
          await dialog.$("button=Cancel").click();
          await expect(dialog).not.toBeDisplayed();
          await expectBodyUnlocked("cancelling Disable all mods");
          await expect(
            $('button[aria-label="Check for updates"]'),
          ).toBeEnabled();
          await assertConflictDisk(
            world,
            "after-cancel-disable",
            CONFLICT_MODS,
            null,
          );
          const observedAt = Date.now();
          let successToastShown = false;
          await browser.waitUntil(async () => {
            successToastShown ||= await $(
              '//*[@data-sonner-toast and contains(., "All mods disabled")]',
            ).isDisplayed();
            return Date.now() - observedAt >= 1000;
          });
          expect(successToastShown).toBe(false);
        },
      );

      await step("badge every conflicting mod", async () => {
        await browser.waitUntil(
          async () =>
            (await $$('[data-testid="mod-conflict-badge"]').length) ===
            CONFLICT_MODS.length,
          { timeoutMsg: "Every conflicting mod should carry a badge" },
        );
      });

      await openConflictsTab();
      await step("list the detected conflicts", async () => {
        // The identical jacket and the packer noise files are not conflicts,
        // so hat-jacket and pants-texture never share a group.
        await expectGroups([
          shown("critical", HAT_JACKET, HAT_PANTS),
          shown("normal", HAT_PANTS, PANTS_TEXTURE),
        ]);
        expect(await sharedFiles(HAT_JACKET, HAT_PANTS)).toEqual([
          "models/outfit/hat.vmdl_c",
        ]);
        expect(await sharedFiles(HAT_PANTS, PANTS_TEXTURE)).toEqual([
          PANTS_COLOR,
          PANTS_MATERIAL,
        ]);
      });

      await step("load hat-pants first", async () => {
        await (
          await group(HAT_JACKET, HAT_PANTS)
        )
          .$(`[data-testid="conflict-provider"][data-mod-id="${HAT_PANTS}"]`)
          .$("button=Load first")
          .click();
        await expectGroups([
          shown("critical", HAT_PANTS, HAT_JACKET),
          shown("normal", HAT_PANTS, PANTS_TEXTURE),
        ]);
      });
      await assertConflictDisk(world, "reordered", RESOLVED, null);

      await step("ignore one file of the material overlap", async () => {
        await ignoreFile([HAT_PANTS, PANTS_TEXTURE], PANTS_COLOR);
        await expectSharedFiles([HAT_PANTS, PANTS_TEXTURE], [PANTS_MATERIAL]);
        await expectGroups([
          shown("critical", HAT_PANTS, HAT_JACKET),
          shown("normal", HAT_PANTS, PANTS_TEXTURE),
        ]);
      });
      await assertConflictDisk(world, "file-ignored", RESOLVED, [], {
        [pairKey(HAT_PANTS, PANTS_TEXTURE)]: [PANTS_COLOR],
      });

      await step("restore the ignored file from Marked as fine", async () => {
        const section = $("button*=Marked as fine (1)");
        await section.waitForDisplayed({
          timeoutMsg: "The ignored file never reached Marked as fine",
        });
        await section.click();
        const row = $('[data-testid="ignored-conflict"]');
        // Fixture mods are named after their ids.
        await expect(row).toHaveText(
          `1 file shared by ${HAT_PANTS} and ${PANTS_TEXTURE}`,
          { containing: true },
        );
        await row.$("button=Restore").click();
        await expectSharedFiles(
          [HAT_PANTS, PANTS_TEXTURE],
          [PANTS_COLOR, PANTS_MATERIAL],
        );
        await expect($("button*=Marked as fine")).not.toBeDisplayed();
      });
      await assertConflictDisk(world, "file-restored", RESOLVED, []);

      await step("mark the material overlap as fine", async () => {
        await (
          await group(HAT_PANTS, PANTS_TEXTURE)
        )
          .$("button=Mark as fine")
          .click();
        await expectGroups([shown("critical", HAT_PANTS, HAT_JACKET)]);
      });
      await assertConflictDisk(world, "ignored", RESOLVED, [
        pairKey(HAT_PANTS, PANTS_TEXTURE),
      ]);
    } else if (process.env.DMM_E2E_PHASE === "restart-conflicts") {
      await assertConflictDisk(world, "restarted", RESOLVED, [
        pairKey(HAT_PANTS, PANTS_TEXTURE),
      ]);
      await openConflictsTab();
      await step("keep the new order and the ignore", async () => {
        await expectGroups([shown("critical", HAT_PANTS, HAT_JACKET)]);
        await expect($("button*=Marked as fine (1)")).toBeDisplayed();
      });

      await step("restore ignored conflicts", async () => {
        await $("button=Restore all").click();
        await expectGroups([
          shown("critical", HAT_PANTS, HAT_JACKET),
          shown("normal", HAT_PANTS, PANTS_TEXTURE),
        ]);
      });
      await assertConflictDisk(world, "restored", RESOLVED, []);
    } else throw new Error("Unknown conflicts phase");

    await expectMembership(
      world,
      { Outfits: [HAT_JACKET, HAT_PANTS] },
      CONFLICTS.id,
    );
    await closeApplication(world, runtime.processId);
    await assertConflictDisk(
      world,
      `closed-${process.env.DMM_E2E_PHASE}`,
      RESOLVED,
      process.env.DMM_E2E_PHASE === "resolve"
        ? [pairKey(HAT_PANTS, PANTS_TEXTURE)]
        : [],
    );
  });
});
