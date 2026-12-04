// The friends panel against the DMM API: friends grouped by presence, a
// request accepted, one sent by SteamID64 and a friend removed after a confirm.
import assert from "node:assert/strict";
import { $, browser, expect } from "@wdio/globals";
import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import { step } from "../support/evidence";
import { fixtureRequests, requestsTo } from "../support/squads-actions";
import {
  FRIENDS_API,
  INVITED,
  OFFLINE_FRIEND,
  OPPONENT,
  REQUESTER,
  TEAMMATE,
} from "../support/squads-fixtures";

const panel = () => $('[role="dialog"]');
/** The text of the friends group whose heading starts with `label`, once it shows. */
const group = async (label: string): Promise<string> => {
  let found = "";
  await browser.waitUntil(
    async () => {
      for (const section of await panel().$$(
        'section[aria-labelledby^="friends-group-"]',
      )) {
        const text = await section.getText();
        if (text.startsWith(label)) {
          found = text;
          return true;
        }
      }
      return false;
    },
    { timeoutMsg: `No friends group "${label}"` },
  );
  return found;
};
const CALLS: [string, string][] = [
  ["POST", FRIENDS_API.accept],
  ["POST", FRIENDS_API.requests],
  ["DELETE", FRIENDS_API.removeOpponent],
];

describe("the friends panel", () => {
  it("answers requests and manages friends through the DMM API", async () => {
    const runtime = await startApplication();
    const world = runtime.roots.world;

    await step("open the friends panel from the avatar", async () => {
      await $('button[aria-label="Friends"]').click();
      await expect(panel()).toBeDisplayed();
      await expect(panel()).toHaveText(
        expect.stringContaining("Signed in as E2E Player"),
      );
    });

    await step("friends are grouped by presence", async () => {
      const inGame = await group("In game (2)");
      expect(inGame).toContain(TEAMMATE.name);
      expect(inGame).toContain(OPPONENT.name);
      expect(await group("Offline (1)")).toContain(OFFLINE_FRIEND.name);
      const together = await panel().$$("li*=Playing with you");
      expect(together).toHaveLength(1);
      await expect(together[0]).toHaveText(
        expect.stringContaining(TEAMMATE.name),
      );
    });

    await step("accept the incoming request", async () => {
      await expect(panel()).toHaveText(expect.stringContaining("Requests (1)"));
      await $(`button[aria-label="Accept ${REQUESTER.name}"]`).click();
      expect(await group("Online (1)")).toContain(REQUESTER.name);
      await expect(panel()).not.toHaveText(
        expect.stringContaining("Requests (1)"),
      );
    });

    await step("send a request by SteamID64", async () => {
      const input = await panel().$(
        'input[placeholder="Steam profile link or SteamID64"]',
      );
      await input.setValue(INVITED.steamId);
      await $('button[aria-label="Send friend request"]').click();
      await expect(panel()).toHaveText(
        expect.stringContaining("Request sent."),
      );
      await expect(panel()).toHaveText(expect.stringContaining("Sent (1)"));
      await expect(panel()).toHaveText(expect.stringContaining(INVITED.name));
      const [sent] = requestsTo(
        await fixtureRequests(world),
        "POST",
        FRIENDS_API.requests,
      );
      assert(sent?.body, "The request was not sent to the DMM API");
      assert.deepEqual(JSON.parse(sent.body), { steamId: INVITED.steamId });
    });

    await step("remove a friend after confirming", async () => {
      await $(`button[aria-label="Remove ${OPPONENT.name}"]`).click();
      await $("button=Remove friend").click();
      await browser.waitUntil(
        async () => !(await panel().getText()).includes(OPPONENT.name),
        { timeoutMsg: `${OPPONENT.name} is still listed` },
      );
      expect(await group("In game (1)")).toContain(TEAMMATE.name);
    });

    await step(
      "every call went to the DMM API as the signed-in user",
      async () => {
        const requests = await fixtureRequests(world);
        for (const [method, path] of CALLS) {
          const calls = requestsTo(requests, method, path);
          expect(calls).toHaveLength(1);
          expect(calls[0]?.headers.authorization).toBeDefined();
        }
      },
    );

    await step("the panel says how to get friends' skins in game", async () => {
      await expect(panel()).toHaveText(
        expect.stringContaining("Turn on Squads under Settings"),
      );
    });

    await closeApplication(world, runtime.processId);
  });
});
