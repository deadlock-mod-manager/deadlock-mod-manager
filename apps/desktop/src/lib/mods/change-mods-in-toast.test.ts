import { describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import en from "@/locales/en.json";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import type { ModChangeOptions, ModChangeOutcome } from "@/types/mod-change";
import type { LocalMod } from "@/types/mods";

mock.module("@/lib/analytics", () => ({ analytics: {} }));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));

const { changeModsInToast } = await import("./change-mods-in-toast");

const i18n = createInstance();
await i18n.init({ lng: "en", resources: { en: { translation: en } } });

const modNamed = (name: string): LocalMod => ({
  ...placeholderModFromManifest(
    name,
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
const worn = modNamed("Worn");
const picked = modNamed("Picked");

const swap = async (
  install: (mod: LocalMod, options: ModChangeOptions) => Promise<void>,
  uninstalled: ModChangeOutcome = { kind: "done" },
) => {
  const shown: string[] = [];
  const show =
    (kind: string) =>
    (title: string, { description }: { description?: string } = {}) => {
      shown.push([kind, title, description].filter(Boolean).join(": "));
      return kind;
    };
  const result = await changeModsInToast({
    modToast: {
      working: show("working"),
      succeeded: show("succeeded"),
      failed: show("failed"),
      notice: show("notice"),
      dismiss: () => {
        shown.push("dismissed");
        return "dismissed";
      },
    },
    mod: picked,
    active: [worn],
    next: [picked],
    uninstall: async (_mod, { onOutcome }) => {
      onOutcome?.(uninstalled);
      return uninstalled.kind === "done";
    },
    install,
    titles: { working: "Changing", failed: "Not changed" },
    t: i18n.t,
  });
  return { result, shown };
};

describe("changing mods in one toast", () => {
  it("ends with the reason when a step fails", async () => {
    const { result, shown } = await swap(async (_mod, { onOutcome }) =>
      onOutcome?.({ kind: "failed", reason: "Disk full" }),
    );
    expect(result).toBe("aborted");
    expect(shown.at(-1)).toBe("failed: Not changed: Disk full");
  });

  it("says which mod is off when the user stops halfway, and nothing when nothing changed", async () => {
    const halfway = await swap(async (_mod, { onOutcome }) =>
      onOutcome?.({ kind: "cancelled" }),
    );
    expect(halfway.shown.at(-1)).toBe("notice: Mod disabled: Worn");

    const atOnce = await swap(async () => undefined, { kind: "cancelled" });
    expect(atOnce.shown.at(-1)).toBe("dismissed");
  });

  it("closes the toast while the file selector asks, then goes on with the answer", async () => {
    const { result, shown } = await swap(async (_mod, { onOutcome }) => {
      setTimeout(() => onOutcome?.({ kind: "done" }), 0);
    });
    expect(result).toBe("applied");
    expect(shown.at(-1)).toBe("dismissed");
  });
});
