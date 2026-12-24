import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { $, expect } from "@wdio/globals";
import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import { ALPHA, BETA } from "../support/profile-fixtures";
import { navigate } from "../support/ui";
import { assertOwnedWorld } from "../support/world";

describe("saved skin sets", () => {
  it("confirms the profile count and preserves both installs on cancel", async () => {
    const runtime = await startApplication();
    const {
      configuration: { roots },
    } = await assertOwnedWorld(runtime.roots.world);
    const files = [
      path.join(roots.appData, "mods", "local-skinset-sample", "skinset.json"),
      ...[ALPHA, BETA].map(({ folder }) =>
        path.join(
          roots.game,
          "game",
          "citadel",
          "addons",
          folder,
          "pak01_dir.vpk",
        ),
      ),
    ];
    const readAll = () => Promise.all(files.map((file) => readFile(file)));
    const before = await readAll();
    await navigate("my-mods");
    await $('[role="tab"][id$="-trigger-skin-sets"]').click();
    const set = $('button[title="Sample set"]');
    await set.click();
    const dialog = $('[role="alertdialog"]');
    await $("button=Delete set").click();
    await expect(dialog).toHaveText(expect.stringContaining("2 profiles"));
    await dialog.$("button=Cancel").click();
    await expect(dialog).not.toBeDisplayed();
    assert.deepEqual(await readAll(), before);
    await $("button=Delete set").click();
    await dialog.$("button=Delete set").click();
    await expect(set).not.toExist();
    for (const file of files)
      await assert.rejects(readFile(file), { code: "ENOENT" });
    await closeApplication(runtime.roots.world, runtime.processId);
  });
});
