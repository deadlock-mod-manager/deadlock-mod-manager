import { afterEach, describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import type { InstallFunction } from "@/hooks/use-install";
import en from "@/locales/en.json";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import { type DownloadableMod, ModStatus } from "@/types/mods";
import { createProfileId } from "@/types/profiles";

const SLUG = "42";

mock.module("@/lib/analytics", () => ({ analytics: {} }));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));

let shown = "";
let retry: ((event: { preventDefault: () => void }) => void) | undefined;
const showToast =
  (kind: string) =>
  (
    title: string,
    { id, action }: { id: string; action?: { onClick: typeof retry } },
  ) => {
    expect(id).toBe(`one-click-install:${SLUG}`);
    retry = action?.onClick;
    shown = `${kind}: ${title}`;
  };
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: {
    loading: showToast("loading"),
    success: showToast("success"),
    error: showToast("error"),
    info: showToast("info"),
    dismiss: () => {
      shown = "";
    },
  },
}));

let queued: DownloadableMod | undefined;
const actualDownloads = await import("@/lib/download/manager");
mock.module("@/lib/download/manager", () => ({
  ...actualDownloads,
  downloadManager: {
    addToQueue: (mod: DownloadableMod) => {
      queued = mod;
    },
    isQueued: () => false,
  },
}));
mock.module("@/components/providers/alert-dialog", () => ({
  useConfirm: () => async () => true,
}));
mock.module("@/hooks/use-hero-detection", () => ({
  detectHeroForMod: async () => null,
}));
const install = mock<InstallFunction>();
mock.module("@/hooks/use-install", () => ({ default: () => ({ install }) }));

const { useLinkedModInstall } = await import("./use-linked-mod-install");
const { usePersistedStore } = await import("@/lib/store");
const { DownloadCancelledError } = await import("@/lib/download/queue");
const { notifyDownloadDiscarded } =
  await import("@/lib/download/discarded-downloads");
const { startOneClickInstall, useOneClickInstalls } =
  await import("@/lib/one-click-installs");

const { status: _status, ...mod } = {
  ...placeholderModFromManifest(
    SLUG,
    {
      enabled: false,
      shard: 0,
      currentVpks: [],
      disabledVpks: [],
      originalVpkNames: [],
    },
    [],
  ),
  metadataPending: false,
  name: "Fixture",
};
const file = {
  url: "https://gamebanana.com/dl/1",
  name: "mod.zip",
  size: 1,
  md5Checksum: null,
  createdAt: null,
  updatedAt: null,
};

const startInstall = async () => {
  const i18n = createInstance();
  await i18n.init({ lng: "en", resources: { en: { translation: en } } });
  const hooks: ReturnType<typeof useLinkedModInstall>[] = [];
  const Probe = () => {
    hooks.push(useLinkedModInstall());
    return null;
  };
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <Probe />
    </I18nextProvider>,
  );
  startOneClickInstall(SLUG, "deep_link");
  hooks[0]?.({
    slug: SLUG,
    mod,
    selectedFiles: [file],
    allFiles: [file],
    entryPoint: "deep_link",
  });
  if (!queued) throw new Error("Nothing was queued");
  expect(shown).toBe("loading: Installing Fixture");
  return queued;
};

const storedStatus = () =>
  usePersistedStore
    .getState()
    .localMods.find(({ remoteId }) => remoteId === SLUG)?.status;

afterEach(() => {
  queued = undefined;
  shown = "";
  install.mockReset();
  useOneClickInstalls.setState({ active: {} });
  usePersistedStore.setState(usePersistedStore.getInitialState(), true);
});

describe("installing a linked mod", () => {
  it.each([
    {
      ending: "is cancelled",
      end: (download: DownloadableMod) =>
        download.onError(new DownloadCancelledError()),
      toast: "info: Install of Fixture cancelled",
    },
    {
      ending: "fails",
      end: (download: DownloadableMod) =>
        download.onError(new Error("Network error")),
      toast: "error: Failed to install Fixture",
    },
    {
      ending: "is deleted with its mod",
      end: () => notifyDownloadDiscarded(SLUG),
      toast: "",
    },
  ])(
    "ends its toast and accepts the link again when the download $ending",
    async ({ end, toast }) => {
      end(await startInstall());

      expect(shown).toBe(toast);
      expect(useOneClickInstalls.getState().active).toEqual({});
    },
  );

  it("does not retry in a profile the user switched to", async () => {
    const download = await startInstall();
    download.onError(new Error("Network error"));
    queued = undefined;

    const { activeProfileId, profiles, localMods } =
      usePersistedStore.getState();
    const otherId = createProfileId("other");
    usePersistedStore.setState({
      activeProfileId: otherId,
      localMods,
      profiles: {
        ...profiles,
        [otherId]: {
          ...profiles[activeProfileId],
          id: otherId,
          folderName: "other",
        },
      },
    });
    retry?.({ preventDefault: () => {} });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(queued).toBeUndefined();
    expect(shown).toBe("");
    expect(useOneClickInstalls.getState().active).toEqual({});
  });

  it.each([
    {
      ending: "succeeds",
      run: (...[target, options]: Parameters<InstallFunction>) =>
        options.onComplete(target, {
          id: SLUG,
          name: "Fixture",
          installed_vpks: ["pak01_dir.vpk"],
        }),
      toast: "success: Fixture installed",
      status: ModStatus.Installed,
    },
    {
      ending: "is refused because the game runs",
      run: (...[target, options]: Parameters<InstallFunction>) =>
        options.onError(target, { kind: "gameRunning", message: "Running" }),
      toast: "info: Fixture was downloaded but not installed",
      status: ModStatus.Downloaded,
    },
    {
      ending: "fails",
      run: (...[target, options]: Parameters<InstallFunction>) =>
        options.onError(target, { kind: "io", message: "Disk is full" }),
      toast: "error: Failed to install Fixture",
      status: ModStatus.Downloaded,
    },
  ])(
    "ends its toast and accepts the link again when the install $ending",
    async ({ run, toast, status }) => {
      install.mockImplementation(async (target, options) => {
        options.onStart(target);
        run(target, options);
        return null;
      });
      (await startInstall()).onComplete("fixture");
      await Promise.resolve();

      expect(shown).toBe(toast);
      expect(storedStatus()).toBe(status);
      expect(useOneClickInstalls.getState().active).toEqual({});
    },
  );
});
