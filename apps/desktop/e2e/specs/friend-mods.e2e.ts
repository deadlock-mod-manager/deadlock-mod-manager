// Friends' mod lists: who uses a mod in the store and on its page, a friend's
// list with an install from it, and the user's own list, sent only once shared.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { $, browser, expect } from "@wdio/globals";
import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import { step } from "../support/evidence";
import { citadelOf, readManifestEnabled } from "../support/fixed-status";
import { catalogVpk } from "../support/gamebanana-fixtures";
import { readLifecycleState } from "../support/lifecycle-oracle";
import { fixtureRequests, requestsTo } from "../support/squads-actions";
import {
  FRIENDS_API,
  OFFLINE_FRIEND,
  OPPONENT,
  TEAMMATE,
} from "../support/squads-fixtures";
import {
  captureView,
  navigate,
  pinEnglish,
  reveal,
  storeCard,
  waitForClickable,
  waitForDisplayed,
  waitForOverlaysClosed,
} from "../support/ui";

const SHARE_SWITCH = 'button[role="switch"]#toggle-friends-share-mods';
const LIST = '[data-testid="friend-mods"]';
const panel = () => $('[role="dialog"]');
const openPanel = async () => {
  await $('button[aria-label="Friends: 1 request waiting"]').click();
  await expect(panel()).toBeDisplayed();
};
/** The "Used by" mark on the store card of `name`. */
const markOn = (name: string) =>
  $(
    `//*[@aria-busy="false"]//*[@title="${name}"]/ancestor::*[.//*[@data-testid="mod-friends"]][1]//*[@data-testid="mod-friends"]`,
  );

describe("friends' mods", () => {
  it("shows who uses a mod, installs from a friend's list and shares the user's own", async () => {
    const runtime = await startApplication();
    const world = runtime.roots.world;
    const published = async () =>
      requestsTo(await fixtureRequests(world), "PUT", FRIENDS_API.myMods).map(
        (request) => JSON.parse(request.body ?? "null"),
      );

    await step("store cards name the friends who use a mod", async () => {
      await pinEnglish();
      await navigate("mods");
      await waitForDisplayed(storeCard(TEAMMATE.mod.name));
      const teammateOnly = markOn(TEAMMATE.mod.name);
      await expect(teammateOnly).toHaveText(
        expect.stringContaining(`Used by ${TEAMMATE.name}`),
      );
      await expect(teammateOnly).not.toHaveText(expect.stringContaining("+"));
      await expect(markOn(OPPONENT.mod.name)).toHaveText(
        expect.stringMatching(/\+1$/),
      );
      await captureView(world, "friend-mods-store.png");
    });

    await step("the mod page links to each friend who uses it", async () => {
      await $(storeCard(OPPONENT.mod.name)).click();
      const section = await $('section[aria-labelledby="mod-friends-title"]');
      await expect(section).toHaveText(expect.stringContaining(TEAMMATE.name));
      await expect(section).toHaveText(expect.stringContaining(OPPONENT.name));
      await captureView(world, "friend-mods-page.png");
      await section.$(`a[title="${OPPONENT.name}'s mods"]`).click();
      await waitForDisplayed(LIST);
      await expect($(LIST).$(`[title="${OPPONENT.mod.name}"]`)).toBeDisplayed();
      await expect($(LIST).$(`[title="${TEAMMATE.mod.name}"]`)).not.toExist();
    });

    await step("the friends panel opens a friend's list", async () => {
      await openPanel();
      await expect(
        panel().$(`a[aria-label="${OFFLINE_FRIEND.name}'s mods"]`),
      ).not.toExist();
      await captureView(world, "friend-mods-panel.png");
      await panel().$(`a[aria-label="${TEAMMATE.name}'s mods"]`).click();
      await waitForOverlaysClosed();
      await expect($(`h2=${TEAMMATE.name}'s mods`)).toBeDisplayed();
      await expect($("body")).toHaveText(
        expect.stringMatching(/2 mods\s+1 more isn't shown/),
      );
      await captureView(world, "friend-mods-list.png");
    });

    await step("a mod installs from the friend's list", async () => {
      await $("#friend-mods-search").setValue("haze");
      await expect($(LIST).$(`[title="${OPPONENT.mod.name}"]`)).not.toExist();
      await $(LIST).$('button[aria-label="Download Mod"]').click();
      const toggle = `[aria-label="Enable mod ${TEAMMATE.mod.name}"]`;
      await waitForClickable(`${LIST} ${toggle}`);
      if (
        (await $(`${LIST} ${toggle}`).getAttribute("aria-checked")) !== "true"
      ) {
        await $(`${LIST} ${toggle}`).click();
      }
      await expect($(`${LIST} ${toggle}`)).toHaveAttribute(
        "aria-checked",
        "true",
      );
    });

    await step("the user's mods are sent only once shared", async () => {
      assert.deepEqual(await published(), []);
      await openPanel();
      const share = await $(SHARE_SWITCH);
      await reveal(share);
      await expect(share).toHaveAttribute("aria-checked", "false");
      await share.click();
      await expect(share).toHaveAttribute("aria-checked", "true");
      await browser.waitUntil(async () => (await published()).length > 0, {
        timeout: 15_000,
        timeoutMsg: "The mod list was not sent",
      });
      for (const list of await published()) {
        assert.deepEqual(list, { remoteIds: [TEAMMATE.mod.id] });
      }
      await captureView(world, "friend-mods-shared.png");
      await browser.keys("Escape");
      await waitForOverlaysClosed();
    });

    await closeApplication(world, runtime.processId);

    const [installed, ...others] = (await readLifecycleState(world)).localMods;
    assert.deepEqual(others, []);
    assert.equal(installed?.remoteId, TEAMMATE.mod.id);
    assert.equal(installed.status, "installed");
    assert.equal(await readManifestEnabled(world, "", TEAMMATE.mod.id), true);
    assert.equal(installed.installedVpks?.length, 1);
    const vpk = await readFile(
      path.join(await citadelOf(world), "addons", installed.installedVpks[0]),
    );
    assert.ok(vpk.equals(catalogVpk(TEAMMATE.mod.name)));
  });
});
