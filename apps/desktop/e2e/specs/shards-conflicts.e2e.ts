import assert from "node:assert/strict";
import { $, $$, browser, expect } from "@wdio/globals";
import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import { step } from "../support/evidence";
import { expectOrderingDialog } from "../support/shard-actions";
import {
  CONFLICT_MODS,
  OVERFLOW_CHALLENGER,
  SHARD_ONE_WINNER,
} from "../support/shard-fixtures";
import {
  assertShardLayout,
  searchPathsFor,
  type ShardExpectation,
} from "../support/shard-oracle";
import { navigate, resizeWindow } from "../support/ui";

const INITIAL: ShardExpectation = {
  loadOrder: CONFLICT_MODS,
  shards: { [SHARD_ONE_WINNER]: 1, [OVERFLOW_CHALLENGER]: 2 },
  searchPaths: searchPathsFor(2),
};
// Loading the overflow mod first pulls it into shard 1 and pushes the mod that
// was 99th across the boundary.
const PROMOTED: ShardExpectation = {
  loadOrder: [
    OVERFLOW_CHALLENGER,
    ...CONFLICT_MODS.filter((id) => id !== OVERFLOW_CHALLENGER),
  ],
  shards: {
    [OVERFLOW_CHALLENGER]: 1,
    [SHARD_ONE_WINNER]: 1,
    [CONFLICT_MODS[98]]: 2,
  },
  searchPaths: searchPathsFor(2),
};

const readGroups = () =>
  $$('[data-testid="conflict-group"]').map(async (row) => ({
    providers: (await row.getAttribute("data-providers")) ?? "",
    severity: (await row.getAttribute("data-severity")) ?? "",
  }));

const libraryCard = (id: string) => $(`[data-library-mod="${id}"]`);

const checkGridFocus = async () => {
  await resizeWindow(1600);
  const first = libraryCard(CONFLICT_MODS[0]);
  const fourth = libraryCard(CONFLICT_MODS[3]);
  await fourth.waitForDisplayed();
  await browser.waitUntil(
    async () =>
      (await fourth.getLocation("y")) === (await first.getLocation("y")),
  );
  const checkbox = await fourth.$('[role="checkbox"]');
  await browser.execute((node: HTMLElement) => node.focus(), checkbox);
  await expect(checkbox).toBeFocused();
  await resizeWindow(1024);
  await browser.waitUntil(
    async () =>
      (await fourth.getLocation("y")) > (await first.getLocation("y")),
  );
  const moved = await fourth.$('[role="checkbox"]');
  await expect(moved).toBeFocused();
  assert.equal(moved.elementId, checkbox.elementId);
  await browser.execute((node: HTMLElement) => node.blur(), moved);
};

const checkConflictBadges = async () => {
  await libraryCard(SHARD_ONE_WINNER)
    .$('[data-testid="mod-conflict-badge"]')
    .waitForExist();
  await expect(libraryCard(OVERFLOW_CHALLENGER)).not.toExist();

  const badgeCounts = new Map<string, number>();
  await browser.waitUntil(
    async () => {
      const mounted = await browser.execute(() => {
        const cards = Array.from(
          document.querySelectorAll("[data-library-mod]"),
        );
        cards.at(-1)?.scrollIntoView({ block: "center", behavior: "instant" });
        return cards.map((card) => ({
          id: card.getAttribute("data-library-mod") ?? "",
          badges: card.querySelectorAll('[data-testid="mod-conflict-badge"]')
            .length,
        }));
      });
      for (const { id, badges } of mounted) badgeCounts.set(id, badges);
      return (
        badgeCounts.has(OVERFLOW_CHALLENGER) &&
        libraryCard(OVERFLOW_CHALLENGER).isDisplayed({ withinViewport: true })
      );
    },
    { interval: 100, timeoutMsg: "Scrolling never reached the overflow mod" },
  );
  await expect(libraryCard(SHARD_ONE_WINNER)).not.toExist();
  assert.deepEqual([...badgeCounts.keys()], CONFLICT_MODS);
  assert.deepEqual(
    [...badgeCounts].filter(([, count]) => count > 0),
    [
      [SHARD_ONE_WINNER, 1],
      [OVERFLOW_CHALLENGER, 1],
    ],
  );
};

/** Providers are listed in load order, so the first one is used in game. */
const expectWinner = (first: string, second: string) =>
  browser.waitUntil(
    async () =>
      JSON.stringify(await readGroups()) ===
      JSON.stringify([
        { providers: `${first},${second}`, severity: "critical" },
      ]),
    { timeoutMsg: `${first} never loaded ahead of ${second}` },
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

describe("conflicts across addon shards", () => {
  it("lets an overflow mod win a conflict and persists the move", async () => {
    const runtime = await startApplication();
    const world = runtime.roots.world;
    await navigate("my-mods");

    if (process.env.DMM_E2E_PHASE === "cross-shard") {
      await assertShardLayout(world, "initial", INITIAL);
      await step("keep focus when a card moves to another row", checkGridFocus);
      await step(
        "scroll the library and check every conflict badge",
        checkConflictBadges,
      );
      await openConflictsTab();
      await expectWinner(SHARD_ONE_WINNER, OVERFLOW_CHALLENGER);

      await step("load the overflow mod first", async () => {
        await $(
          `[data-testid="conflict-provider"][data-mod-id="${OVERFLOW_CHALLENGER}"]`,
        )
          .$("button=Load first")
          .click();
        await expectWinner(OVERFLOW_CHALLENGER, SHARD_ONE_WINNER);
      });
      await assertShardLayout(world, "promoted", PROMOTED);
      await expectOrderingDialog(PROMOTED.loadOrder);
    } else if (process.env.DMM_E2E_PHASE === "restart-cross-shard") {
      await assertShardLayout(world, "restarted", PROMOTED);
      await openConflictsTab();
      await expectWinner(OVERFLOW_CHALLENGER, SHARD_ONE_WINNER);
      await expectOrderingDialog(PROMOTED.loadOrder);
    } else throw new Error("Unknown cross-shard conflict phase");

    await closeApplication(world, runtime.processId);
    await assertShardLayout(
      world,
      `closed-${process.env.DMM_E2E_PHASE}`,
      PROMOTED,
    );
  });
});
