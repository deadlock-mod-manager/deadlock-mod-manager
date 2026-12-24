import type { TFunction } from "i18next";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import {
  applyHeroSelection,
  type HeroSelectionResult,
} from "@/lib/mods/hero-selection";
import type { createModToast } from "@/lib/mods/mod-toast";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import type { ModChangeOptions, ModChangeOutcome } from "@/types/mod-change";
import { type LocalMod, ModStatus } from "@/types/mods";

interface ChangeModsOptions {
  modToast: ReturnType<typeof createModToast>;
  /** The mod whose cover the toast shows. */
  mod: LocalMod;
  /** The mods that are on now, out of those this change is about. */
  active: LocalMod[];
  /** The mods that should be on afterwards. */
  next: LocalMod[];
  uninstall: (mod: LocalMod, options: ModChangeOptions) => Promise<boolean>;
  install: (mod: LocalMod, options: ModChangeOptions) => Promise<void>;
  titles: { working: string; failed: string };
  t: TFunction;
}

interface Run {
  done: number;
  last: ModChangeOutcome;
}

const isIn = (mods: LocalMod[], { remoteId }: LocalMod) =>
  mods.some((entry) => entry.remoteId === remoteId);

/** `onAsk` runs when the change returns without an outcome: a file selector is open and asks first. */
const waitForOutcome = (
  change: (options: ModChangeOptions) => Promise<boolean | void>,
  onAsk: () => void,
) =>
  new Promise<ModChangeOutcome>((resolve, reject) => {
    let reported = false;
    change({
      onOutcome: (outcome) => {
        reported = true;
        resolve(outcome);
      },
    }).then(() => {
      if (!reported) onAsk();
    }, reject);
  });

/**
 * Turns mods off and on as one operation with one toast. It ends the toast
 * itself unless the result is "applied", which the caller words.
 */
export const changeModsInToast = async ({
  modToast,
  mod,
  active,
  next,
  uninstall,
  install,
  titles,
  t,
}: ChangeModsOptions): Promise<HeroSelectionResult> => {
  const steps =
    active.filter((entry) => !isIn(next, entry)).length +
    next.filter((entry) => !isIn(active, entry)).length;
  const turnedOff: string[] = [];
  const run: Run = { done: 0, last: { kind: "done" } };

  const step = async (
    change: (options: ModChangeOptions) => Promise<boolean | void>,
  ) => {
    modToast.working(titles.working, { progress: run.done / steps });
    run.last = await waitForOutcome(change, modToast.dismiss);
    if (run.last.kind !== "done") return false;
    run.done += 1;
    return true;
  };
  const isOn = () =>
    findLocalMod(usePersistedStore.getState().localMods, mod.remoteId)
      ?.status === ModStatus.Installed;
  const fail = (reason: string | undefined) =>
    modToast.failed(titles.failed, { description: reason, isOn: isOn() });

  try {
    const result = await applyHeroSelection(active, next, {
      uninstall: async (entry) => {
        const isOff = await step((options) => uninstall(entry, options));
        if (isOff) turnedOff.push(entry.name);
        return isOff;
      },
      install: (entry) => step((options) => install(entry, options)),
    });
    if (result !== "aborted") return result;
    if (run.last.kind === "failed") {
      fail(run.last.reason);
    } else if (turnedOff.length > 0) {
      modToast.notice(t("mods.disableSuccess"), {
        description: turnedOff.join(", "),
        isOn: isOn(),
      });
    } else {
      modToast.dismiss();
    }
    return result;
  } catch (error) {
    logger
      .withMetadata({ modId: mod.remoteId })
      .withError(error)
      .error("Failed to change which mods are on");
    fail(getErrorMessage(error));
    return "aborted";
  }
};
