import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { ModDto } from "@deadlock-mods/shared";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import { ModStatus } from "@/types/mods";

const calls: string[] = [];
let hide = () => {};
const record = (kind: string) => (title: string) =>
  calls.push(`${kind}: ${title}`);

mock.module("@/lib/analytics", () => ({ analytics: {} }));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: {
    loading: (title: string, options: { cancel: { onClick: () => void } }) => {
      calls.push(`loading: ${title}`);
      hide = options.cancel.onClick;
    },
    success: record("success"),
    warning: record("warning"),
    error: record("error"),
    dismiss: () => calls.push("dismissed"),
  },
}));

const { default: i18n } = await import("@/lib/i18n");
await i18n.changeLanguage("en");
const { downloadsToast } = await import("./downloads-toast");
const { usePersistedStore } = await import("@/lib/store");

const createMod = (remoteId: string, name: string): ModDto => ({
  ...placeholderModFromManifest(
    remoteId,
    {
      enabled: false,
      shard: 0,
      currentVpks: [],
      disabledVpks: [],
      originalVpkNames: [],
    },
    [],
  ),
  name,
});
const first = createMod("1", "Neon Haze");
const second = createMod("2", "Arctic Infernus");

const setStatus = (mod: ModDto, status: ModStatus) =>
  usePersistedStore.getState().setModStatus(mod.remoteId, status);

beforeEach(() => {
  usePersistedStore.setState({ localMods: [] });
  for (const mod of [first, second]) {
    usePersistedStore.getState().addLocalMod(mod);
  }
  calls.length = 0;
});

describe("downloads toast", () => {
  it("stays hidden once the user hides it, and still shows the result", () => {
    const download = downloadsToast.follow(first);
    expect(calls).toEqual(["loading: Downloading Neon Haze"]);

    hide();
    calls.length = 0;
    setStatus(first, ModStatus.Extracting);
    expect(calls).toEqual([]);

    download.downloaded();
    expect(calls).toEqual(["success: Neon Haze downloaded!"]);

    calls.length = 0;
    downloadsToast.follow(second).cancelled();
    expect(calls).toEqual([
      "loading: Downloading Arctic Infernus",
      "dismissed",
    ]);
  });

  it("shows one result once the last download ends", () => {
    const one = downloadsToast.follow(first);
    const two = downloadsToast.follow(second);
    one.downloaded();
    expect(calls.at(-1)).toBe("loading: Downloading Arctic Infernus");

    two.failed("The server stopped responding");
    expect(calls.at(-1)).toBe("warning: 1 downloaded, 1 failed");
  });

  it("closes for a paused download and comes back when it resumes", () => {
    const download = downloadsToast.follow(second);
    setStatus(second, ModStatus.Paused);
    expect(calls.at(-1)).toBe("dismissed");

    setStatus(second, ModStatus.Downloading);
    expect(calls.at(-1)).toBe("loading: Downloading Arctic Infernus");
    download.cancelled();
  });
});
