import { describe, expect, it, mock } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as tauriCore from "@tauri-apps/api/core";
import { renderToStaticMarkup } from "react-dom/server";
import type { GuardedCommand } from "@/lib/game-guard";
import { type LocalMod, type ModFileTree, ModStatus } from "@/types/mods";

const GUARDED: ReadonlySet<string> = new Set([
  "install_mod",
  "copy_selected_vpks_from_archive",
]);

mock.module("@tauri-apps/api/core", () => ({
  ...tauriCore,
  invoke: async (command: string) => {
    if (GUARDED.has(command)) {
      throw { kind: "gameRunning", message: "Game is running" };
    }
    throw new Error(`Unexpected command ${command}`);
  },
}));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@/lib/analytics", () => ({
  analytics: {},
  trackInstallOptions: <T,>(_mod: LocalMod, options: T) => options,
}));
mock.module("@/components/providers/alert-dialog", () => ({
  useConfirm: () => async () => false,
}));
mock.module("@/components/providers/model-conflict", () => ({
  useModelConflictPrompt: () => async () => null,
}));
const { useUnattendedModSwap } = await import("./use-unattended-mod-swap");
const { setGameGuardPrompt } = await import("@/lib/game-guard");
const { usePersistedStore } = await import("@/lib/store");

const mod: LocalMod = {
  id: "fixture",
  remoteId: "42",
  name: "Yamato Remodel",
  description: null,
  remoteUrl: "https://gamebanana.com/mods/42",
  category: "Skins",
  likes: 0,
  author: "Fixture",
  modAuthorId: null,
  downloadable: true,
  tags: [],
  images: [],
  hero: null,
  isAudio: false,
  isMap: false,
  audioUrl: null,
  downloadCount: 0,
  isNSFW: false,
  isObsolete: false,
  isBlacklisted: false,
  blacklistReason: null,
  blacklistedAt: null,
  blacklistedBy: null,
  filesUpdatedAt: null,
  metadata: null,
  dependencies: null,
  overrides: null,
  createdAt: null,
  updatedAt: null,
  remoteAddedAt: new Date(0),
  remoteUpdatedAt: new Date(0),
  status: ModStatus.Downloaded,
};

const file = (name: string, archiveName: string) => ({
  name,
  path: name,
  size: 1,
  is_selected: true,
  archive_name: archiveName,
});

const SINGLE_FILE: ModFileTree = {
  files: [file("pak01_dir.vpk", "")],
  total_files: 1,
  has_multiple_files: false,
};

const ARCHIVED_VARIANTS: ModFileTree = {
  files: [file("a.vpk", "base.zip"), file("b.vpk", "base.zip")],
  total_files: 2,
  has_multiple_files: true,
};

const renderSwap = (options?: { refuseIfGameRunning: boolean }) => {
  const swaps: ReturnType<typeof useUnattendedModSwap>[] = [];
  const Probe = () => {
    swaps.push(useUnattendedModSwap(options));
    return null;
  };
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <Probe />
    </QueryClientProvider>,
  );
  const swap = swaps[0];
  if (!swap) throw new Error("useUnattendedModSwap did not render");
  return swap;
};

const promptedWhilePuttingOn = async (
  tree: ModFileTree,
  options?: { refuseIfGameRunning: boolean },
) => {
  const prompted: GuardedCommand[] = [];
  setGameGuardPrompt(async (command) => {
    prompted.push(command);
    return false;
  });
  const installed = await renderSwap(options).installMod(
    mod,
    tree,
    { analyticsEntryPoint: "library", analyticsOperationKind: "randomize" },
    { id: usePersistedStore.getState().activeProfileId, folder: null },
  );
  setGameGuardPrompt(null);
  return { installed, prompted };
};

describe("putting a mod on unattended while the game runs", () => {
  it.each([
    ["install_mod", SINGLE_FILE],
    ["copy_selected_vpks_from_archive", ARCHIVED_VARIANTS],
  ] as const)(
    "offers the launch randomizer the game guard override at %s",
    async (command, tree) => {
      expect(await promptedWhilePuttingOn(tree)).toEqual({
        installed: false,
        prompted: [command],
      });
    },
  );

  it.each([SINGLE_FILE, ARCHIVED_VARIANTS])(
    "never prompts for squad skins",
    async (tree) => {
      expect(
        await promptedWhilePuttingOn(tree, { refuseIfGameRunning: true }),
      ).toEqual({ installed: false, prompted: [] });
    },
  );
});
