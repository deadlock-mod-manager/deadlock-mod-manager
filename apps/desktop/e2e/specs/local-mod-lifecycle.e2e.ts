import { startApplication } from "../support/application";
import {
  ADD_MODS_DROP_AREA,
  dropFilePaths,
  openAddLocalMod,
} from "../support/ui";
import { observeUntil } from "../support/observations";
import { closeApplication } from "../support/application-exit";
import { $, browser, expect } from "@wdio/globals";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  assertLifecycleDisk,
  readLifecycleState,
} from "../support/lifecycle-oracle";
import { selectNativeFixture } from "../support/native-picker";

const checkpointSchema = z.object({ modId: z.string(), processId: z.number() });

const openLibrary = async (): Promise<void> => {
  const link = await $('a[href="/my-mods"]');
  await link.waitForClickable();
  await link.click();
  await expect($('[title="e2e-local-mod"]')).toBeDisplayed();
};

const waitForStatus = async (
  world: string,
  status: string,
): Promise<string> => {
  const state = await observeUntil(
    "Persisted lifecycle state did not reach " + status,
    () => readLifecycleState(world),
    (state) => {
      if (status === "deleted") return state.localMods.length === 0;
      const mod = state.localMods[0];
      // The profile's enabled flag persists separately from the mod status.
      const enabled =
        mod &&
        state.profiles[state.activeProfileId]?.enabledMods[mod.remoteId]
          ?.enabled === true;
      return (
        mod?.status === status && (status === "installed" ? enabled : !enabled)
      );
    },
  );
  return state.localMods[0]?.remoteId ?? "";
};

const toggle = async (
  world: string,
  modId: string,
  enabled: boolean,
  step: string,
): Promise<void> => {
  const control = await $('[role="switch"]');
  await control.waitForClickable();
  await control.click();
  const status = enabled ? "installed" : "downloaded";
  await waitForStatus(world, status);
  await expect($('[role="switch"]')).toHaveAttribute(
    "aria-checked",
    String(enabled),
  );
  await assertLifecycleDisk(world, step, modId, status);
};

describe("local mod lifecycle", () => {
  it("keeps UI, manifest, store, and bytes consistent across a fresh process", async () => {
    const recoveryCase =
      process.env.DMM_E2E_CASE_ID === "local-mod-name-recovery";
    const settledStatus = recoveryCase ? "downloaded" : "installed";
    const runtime = await startApplication();
    const world = runtime.roots.world;
    const checkpointPath = path.join(
      world,
      "artifacts",
      "lifecycle-checkpoint.json",
    );
    if (
      process.env.DMM_E2E_PHASE === "import-toggle" ||
      process.env.DMM_E2E_PHASE === "import"
    ) {
      if (!recoveryCase) {
        await $('a[href="/modding"]').click();
        const picker = $("button=Choose a VPK");
        await picker.waitForDisplayed();
        await browser.execute(
          (button) => {
            const transfer = new DataTransfer();
            transfer.items.add(new File(["fixture"], "test.vpk"));
            const drag = (type: string) =>
              new DragEvent(type, {
                bubbles: true,
                cancelable: true,
                dataTransfer: transfer,
              });
            document.body.dispatchEvent(drag("dragenter"));
            button.dispatchEvent(drag("dragenter"));
            button.dispatchEvent(drag("dragover"));
            button.dispatchEvent(drag("drop"));
          },
          await picker,
        );
        await expect(
          $('//*[@data-sonner-toast and contains(., "original VPK")]'),
        ).toBeDisplayed();
        await expect($("p=Drop to add a mod")).not.toBeDisplayed();
        await expect(picker).toBeClickable();
      }
      const link = await $('a[href="/my-mods"]');
      await link.waitForClickable();
      await link.click();
      await openAddLocalMod();
      const dropArea = await $(ADD_MODS_DROP_AREA);
      await dropArea.waitForClickable();
      if (process.env.DMM_E2E_CASE_ID === "local-mod-name-recovery") {
        await dropFilePaths([
          path.join(world, "fixtures", "e2e-local-mod.vpk"),
        ]);
      } else {
        await selectNativeFixture(runtime.processId, world, () =>
          dropArea.click(),
        );
      }
      const add = await $('[role="dialog"]').$("button=Add");
      await add.waitForClickable();
      await add.click();
      const modId = await waitForStatus(world, "downloaded");
      await openLibrary();
      await expect($('[role="switch"]')).toHaveAttribute(
        "aria-checked",
        "false",
      );
      await assertLifecycleDisk(world, "imported", modId, "downloaded");
      const parsed = await browser.execute(
        (filePath: string) =>
          window.__TAURI_INTERNALS__.invoke<{
            entries: Array<{ fullPath: string }>;
          }>("parse_vpk_file", { filePath }),
        path.join(world, "fixtures", "e2e-local-mod.vpk"),
      );
      expect(parsed.entries.map((entry) => entry.fullPath)).toEqual([
        "scripts/e2e-lifecycle.txt",
      ]);
      if (!recoveryCase) {
        await toggle(world, modId, true, "enabled");
        await toggle(world, modId, false, "disabled");
        await toggle(world, modId, true, "reenabled");
      }
      await writeFile(
        checkpointPath,
        JSON.stringify({ modId, processId: runtime.processId }),
      );
    } else if (process.env.DMM_E2E_PHASE === "restart-delete") {
      const checkpoint = checkpointSchema.parse(
        JSON.parse(await readFile(checkpointPath, "utf8")),
      );
      expect(runtime.processId).not.toBe(checkpoint.processId);
      await openLibrary();
      await expect($('[role="switch"]')).toHaveAttribute(
        "aria-checked",
        String(!recoveryCase),
      );
      await waitForStatus(world, settledStatus);
      await assertLifecycleDisk(
        world,
        "restarted",
        checkpoint.modId,
        settledStatus,
      );
      const remove = await $('button[aria-label="Remove mod"]');
      await remove.waitForClickable();
      await remove.click();
      const confirm = await $('[role="alertdialog"]').$("button=Delete");
      await confirm.waitForClickable();
      await confirm.click();
      await waitForStatus(world, "deleted");
      await expect($('[title="e2e-local-mod"]')).not.toExist();
      await assertLifecycleDisk(world, "deleted", checkpoint.modId, "deleted");
    } else {
      throw new Error("Unknown lifecycle phase");
    }
    await closeApplication(world, runtime.processId);
    const checkpoint = checkpointSchema.parse(
      JSON.parse(await readFile(checkpointPath, "utf8")),
    );
    await assertLifecycleDisk(
      world,
      `closed-${process.env.DMM_E2E_PHASE}`,
      checkpoint.modId,
      process.env.DMM_E2E_PHASE === "restart-delete"
        ? "deleted"
        : settledStatus,
    );
  });
});
