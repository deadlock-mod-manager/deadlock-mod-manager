import { startApplication } from "../support/application";
import {
  ADD_MODS_DROP_AREA,
  dropFilePaths,
  openAddLocalMod,
} from "../support/ui";
import { closeApplication } from "../support/application-exit";
import { observeUntil } from "../support/observations";
import { readLifecycleState } from "../support/lifecycle-oracle";
import { selectNativeFixture } from "../support/native-picker";
import { assertOwnedWorld } from "../support/world";
import { $, browser } from "@wdio/globals";
import { appendFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

type Flow = { source: "picker" | "drop" | "drop-path"; fileName: string };

const flows = {
  "local-mod-large-picker-vpk": { source: "picker", fileName: "large-mod.vpk" },
  "local-mod-large-picker-zip": { source: "picker", fileName: "large-mod.zip" },
  "local-mod-large-drop-vpk": { source: "drop", fileName: "large-mod.vpk" },
  "local-mod-large-drop-zip": { source: "drop", fileName: "large-mod.zip" },
  "local-mod-large-drop-path-vpk": {
    source: "drop-path",
    fileName: "large-mod.vpk",
  },
  "local-mod-large-drop-path-zip": {
    source: "drop-path",
    fileName: "large-mod.zip",
  },
} satisfies Record<string, Flow>;

// A drop carries either a renderer File or only a file:// path, as drops from
// some applications do (see dropFilePaths). ChromeDriver fills a file input
// with a disk-backed File, as a drag from another application gives. A 1 GiB
// File built from Blobs in the renderer is paged to disk and sometimes can't
// be read back.
const dropRendererFile = async (source: string): Promise<void> => {
  await browser.execute(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.id = "e2e-drop-source";
    input.hidden = true;
    document.body.append(input);
  });
  await $("#e2e-drop-source").addValue(source);
  await browser.execute((selector: string) => {
    const input = document.querySelector<HTMLInputElement>("#e2e-drop-source");
    const file = input?.files?.[0];
    if (!input || !file) throw new Error("The file input holds no file");
    input.remove();
    const transfer = new DataTransfer();
    transfer.items.add(file);
    document.querySelector(selector)?.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    );
  }, ADD_MODS_DROP_AREA);
};

const findFile = async (
  directory: string,
  name: string,
): Promise<string | null> => {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const found = await findFile(entryPath, name);
      if (found) return found;
    } else if (entry.name === name) {
      return entryPath;
    }
  }
  return null;
};

describe("large local mod import", () => {
  it("imports a large mod without crashing the webview", async () => {
    const caseId = process.env.DMM_E2E_CASE_ID ?? "";
    const flow = Object.hasOwn(flows, caseId)
      ? flows[caseId as keyof typeof flows]
      : undefined;
    if (!flow) throw new Error(`Unknown case ${caseId}`);
    const runtime = await startApplication();
    const world = runtime.roots.world;
    const { roots } = (await assertOwnedWorld(world)).configuration;
    const fixtures =
      flow.source === "drop"
        ? path.join(roots.appData, "e2e-drop")
        : path.join(world, "fixtures");
    const fixture = path.join(fixtures, flow.fileName);
    const log = path.join(world, "artifacts", "local-mod-large.log");
    const before = (await readLifecycleState(world)).localMods.length;

    const link = await $('a[href="/my-mods"]');
    await link.waitForClickable();
    await link.click();
    await openAddLocalMod();
    const dropArea = await $(ADD_MODS_DROP_AREA);
    await dropArea.waitForClickable();

    const started = Date.now();
    if (flow.source === "picker") {
      await selectNativeFixture(
        runtime.processId,
        world,
        () => dropArea.click(),
        flow.fileName,
      );
    } else if (flow.source === "drop-path") {
      await dropFilePaths([fixture]);
    } else {
      await dropRendererFile(fixture);
    }

    // A dropped File is staged to disk before the details step opens.
    const dialog = await $('[role="dialog"]');
    const add = await dialog.$("button=Add");
    await add.waitForClickable({ timeout: 240_000 });
    await add.click();

    // Manifest recovery can add a placeholder before metadata and cleanup finish.
    await dialog.waitForDisplayed({ reverse: true, timeout: 240_000 });
    const state = await observeUntil(
      "Large mod was not added",
      () => readLifecycleState(world),
      (value) => value.localMods.length > before,
      240_000,
    );
    const elapsed = Date.now() - started;
    const memory = await browser.execute(() => {
      const heap = (
        performance as Performance & {
          memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
        }
      ).memory;
      return heap
        ? { used: heap.usedJSHeapSize, limit: heap.jsHeapSizeLimit }
        : null;
    });
    const modId = state.localMods.at(-1)?.remoteId ?? "";
    const imported = await findFile(
      path.join(roots.appData, "mods", modId),
      "large-mod.vpk",
    );
    const importedSize = imported ? (await stat(imported)).size : null;
    await appendFile(
      log,
      `${JSON.stringify({ caseId, elapsed, memory, modId, imported, importedSize })}\n`,
    );
    const expectedSize = (await stat(path.join(fixtures, "large-mod.vpk")))
      .size;
    if (importedSize !== expectedSize)
      throw new Error(
        `Imported VPK ${imported} has ${importedSize} bytes, expected ${expectedSize}`,
      );
    // The copy staged when the file was dropped is removed once it is imported.
    await observeUntil(
      "Staged drop was not discarded",
      () =>
        stat(path.join(roots.appData, "dropped-mods")).then(
          () => true,
          () => false,
        ),
      (staged) => !staged,
    );
    await closeApplication(world, runtime.processId);
  });
});
