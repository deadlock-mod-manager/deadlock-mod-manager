import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import en from "@/locales/en.json";

const calls: string[] = [];
mock.module("@/lib/analytics", () => ({ analytics: {} }));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: {
    loading: (title: string) => calls.push(title),
    success: (title: string) => calls.push(title),
    dismiss: () => calls.push("dismissed"),
  },
}));

const { followBatchUpdate, showBatchUpdateComplete } =
  await import("./batch-update-toast");
const { usePersistedStore } = await import("@/lib/store");

const i18n = createInstance();
await i18n.init({ lng: "en", resources: { en: { translation: en } } });

const mod = {
  ...placeholderModFromManifest(
    "42",
    {
      enabled: true,
      shard: 0,
      currentVpks: ["pak01_dir.vpk"],
      disabledVpks: [],
      originalVpkNames: ["pak01_dir.vpk"],
    },
    ["pak01_dir.vpk"],
  ),
  name: "Neon Haze",
};

const download = (overallProgress: number) =>
  usePersistedStore.getState().setBatchUpdateProgress({
    currentStep: "downloading",
    modIds: [mod.remoteId],
    currentModId: mod.remoteId,
    currentMod: mod.name,
    completedMods: 0,
    totalMods: 1,
    overallProgress,
    isDownloading: true,
    isInstalling: false,
  });

beforeEach(() => {
  calls.length = 0;
});

afterEach(() => {
  usePersistedStore.getState().setBatchUpdateProgress(null);
});

describe("batch update toast", () => {
  it("takes over when the dialog closes and gives way when it opens again", () => {
    let dialogOpen = true;
    const follower = followBatchUpdate([mod], () => dialogOpen, i18n.t);
    download(10);
    expect(calls).not.toContain("Updating Neon Haze");

    dialogOpen = false;
    follower.sync();
    download(20);
    expect(calls.at(-1)).toBe("Updating Neon Haze");

    dialogOpen = true;
    follower.sync();
    expect(calls.at(-1)).toBe("dismissed");
    follower.finish();
  });

  it("never leaves the progress toast up or brings it back after the end", () => {
    const quiet = followBatchUpdate([mod], () => false, i18n.t);
    download(10);
    quiet.finish();
    expect(calls).toEqual(["Updating Neon Haze", "dismissed"]);

    calls.length = 0;
    const settled = followBatchUpdate([mod], () => false, i18n.t);
    download(20);
    settled.finish(() => showBatchUpdateComplete([mod], () => true, i18n.t));
    download(30);
    expect(calls).toEqual(["Updating Neon Haze", "Update complete"]);
  });
});
