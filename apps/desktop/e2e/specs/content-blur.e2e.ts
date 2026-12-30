import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { $, browser, expect } from "@wdio/globals";
import { z } from "zod";
import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import { navigate } from "../support/ui";
import {
  openSettings,
  readSettings,
  setSwitch,
} from "../support/settings-actions";
import { observeUntil } from "../support/observations";

const SKIN = "E2E Local Adult Skin";
const IMAGE = `article:has(> button[aria-label="${SKIN}"]) img`;
const image = () => $(IMAGE);
const openSkin = async () => {
  await navigate("skins");
  await $('a[href$="hero=Infernus"]').click();
};
// Linux can use a blurred canvas in place of the CSS filter.
const assertBlur = async (blurred: boolean) => {
  await image().waitForExist();
  await browser.waitUntil(
    async () =>
      (await browser.execute((selector: string) => {
        const element = document.querySelector<HTMLElement>(selector);
        if (!element) return null;
        element
          .closest("article")
          ?.scrollIntoView({ block: "center", behavior: "instant" });
        for (
          let node: HTMLElement | null = element;
          node;
          node = node.parentElement
        )
          if (getComputedStyle(node).filter === "blur(16px)") return true;
        return !!element.parentElement?.parentElement?.querySelector(
          ":scope > canvas",
        );
      }, IMAGE)) === blurred,
    { timeoutMsg: `Expected adult preview blur to be ${blurred}` },
  );
};

describe("NSFW preview preferences", () => {
  it("remembers per-item reveals and honors the remember and disable-blur settings", async () => {
    const runtime = await startApplication();
    const world = runtime.roots.world;
    const editing = process.env.DMM_E2E_PHASE === "reveal-content";
    const checkpoint = path.join(world, "artifacts", "blur-process.json");
    await openSkin();
    if (editing) {
      await assertBlur(true);
      await $(
        `//article[button[@aria-label="${SKIN}"]]//button[normalize-space()="Show"]`,
      ).click();
      await assertBlur(false);
      await observeUntil(
        "Remembered reveal persisted",
        () => readSettings(world),
        (state) =>
          z.record(z.string(), z.boolean()).parse(state.perItemNSFWOverrides)[
            "local-adult-skin"
          ] === true,
      );
      await writeFile(
        checkpoint,
        JSON.stringify({ processId: runtime.processId }),
      );
    } else {
      const previous = z
        .object({ processId: z.number() })
        .parse(JSON.parse(await readFile(checkpoint, "utf8")));
      assert.notEqual(previous.processId, runtime.processId);
      await assertBlur(false);
      await openSettings("privacy");
      await setSwitch('[aria-label="Remember Per-Item Choices"]', false);
      await openSkin();
      await assertBlur(true);
      await openSettings("privacy");
      await setSwitch('[aria-label="Disable NSFW Blur"]', true);
      await openSkin();
      await assertBlur(false);
      await expect(image()).toBeDisplayed();
      await openSettings("privacy");
      await setSwitch('[aria-label="Disable NSFW Blur"]', false);
      await openSkin();
      await assertBlur(true);
    }
    await browser.saveScreenshot(
      path.join(
        world,
        "artifacts",
        `blur-${editing ? "revealed" : "restarted"}.png`,
      ),
    );
    await closeApplication(world, runtime.processId);
  });
});
