import { describe, expect, it, mock } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { InstallWithCollectionOptions } from "@/hooks/use-install-with-collection";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import { type InstallableMod, type LocalMod, ModStatus } from "@/types/mods";

const install = mock(
  async (
    mod: LocalMod,
    options: InstallWithCollectionOptions,
  ): Promise<InstallableMod | null> => {
    const result = { id: mod.remoteId, name: mod.name, installed_vpks: [] };
    options.onComplete(mod, result);
    return result;
  },
);

mock.module("@/lib/analytics", () => ({ analytics: {} }));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: { success: () => {}, error: () => {}, info: () => {} },
}));
mock.module("@/components/providers/alert-dialog", () => ({
  useConfirm: () => async () => true,
}));
mock.module("@/hooks/use-install-with-collection", () => ({
  default: () => ({ install }),
}));

const { useInstallAction } = await import("./use-install-action");
const { usePersistedStore } = await import("@/lib/store");

const renderAction = () => {
  const actions: ReturnType<typeof useInstallAction>[] = [];
  const Probe = () => {
    actions.push(useInstallAction());
    return null;
  };
  renderToStaticMarkup(<Probe />);
  const action = actions[0];
  if (!action) throw new Error("useInstallAction did not render");
  return action.performInstall;
};

const squadDownload: LocalMod = {
  ...placeholderModFromManifest(
    "100",
    {
      enabled: false,
      shard: 0,
      currentVpks: ["pak01_dir.vpk"],
      disabledVpks: [],
      originalVpkNames: ["pak01_dir.vpk"],
    },
    ["pak01_dir.vpk"],
  ),
  status: ModStatus.Downloaded,
  downloadedForSquad: true,
};

const seedMods = (mods: LocalMod[]) => {
  const { activeProfileId, profiles } = usePersistedStore.getState();
  const profile = profiles[activeProfileId];
  if (!profile) throw new Error("No active profile");
  usePersistedStore.setState({
    localMods: mods,
    profiles: { ...profiles, [activeProfileId]: { ...profile, mods } },
  });
};

describe("useInstallAction", () => {
  it("passes a refusal to override the game guard through to the install", async () => {
    await renderAction()(squadDownload, "other", undefined, true);
    expect(install.mock.calls[0]?.[1].refuseIfGameRunning).toBe(true);
  });

  it("makes a squad download the user installs by hand their own", async () => {
    seedMods([squadDownload]);
    await renderAction()(squadDownload, "other");
    const stored = usePersistedStore
      .getState()
      .localMods.find((entry) => entry.remoteId === squadDownload.remoteId);
    expect(stored?.downloadedForSquad).toBeUndefined();
  });
});
