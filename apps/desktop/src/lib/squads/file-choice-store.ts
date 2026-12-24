import type { LoadoutMod } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { create } from "zustand";
import i18n from "@/lib/i18n";
import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import type { ModFileTree } from "@/types/mods";
import {
  awaitsFileChoice,
  type FileChoice,
  isStaleChoice,
  withTriedSelection,
} from "./file-choice";
import { clearFailures } from "./proposals";
import { requestReception } from "./reception";
import type { Offer } from "./reconcile.types";
import { rememberChosenTree } from "./squad-skin-tree";

const logger = createLogger("squad-reception");

const NEEDS_FILE_CHOICE_TOAST_ID = "squad-needs-file-choice";

let openModPage: (remoteId: string) => void = () => undefined;

/** Registered by the renderer, which can reach the router. */
export const setModPageOpener = (open: (remoteId: string) => void): void => {
  openModPage = open;
};

/** Friend skins whose files cannot be picked without asking, by remote id. */
export const useNeedsFileChoice = create<{
  mods: ReadonlyMap<string, FileChoice>;
  /** Skins a friend now shares with a file selection not tried yet. */
  retrying: ReadonlySet<string>;
}>()(() => ({ mods: new Map(), retrying: new Set() }));

/** Whether the toast about them is open. It waits for an answer, so it has to follow what is still needed. */
let isAsking = false;

const skinsToDownloadByHand = () => {
  const { mods, retrying } = useNeedsFileChoice.getState();
  const inLibrary = new Set(
    usePersistedStore.getState().localMods.map((mod) => mod.remoteId),
  );
  return [...mods].filter(
    ([id, choice]) =>
      choice.kind === "files" && !inLibrary.has(id) && !retrying.has(id),
  );
};

/** One toast, replaced as more are found, names every skin the user has to download themselves. */
export const showNeededFileChoices = (): void => {
  const pending = skinsToDownloadByHand();
  const [only, ...others] = pending;
  if (!only) {
    isAsking = false;
    toast.dismiss(NEEDS_FILE_CHOICE_TOAST_ID);
    return;
  }
  isAsking = true;
  const stopAsking = () => {
    isAsking = false;
  };
  toast.info(
    i18n.t("squads.reception.needsFileChoice", { count: pending.length }),
    {
      id: NEEDS_FILE_CHOICE_TOAST_ID,
      description: i18n.t("squads.reception.needsFileChoiceBody", {
        count: pending.length,
        mod: pending.map(([, choice]) => choice.name).join(", "),
      }),
      duration: Number.POSITIVE_INFINITY,
      onDismiss: stopAsking,
      action:
        others.length === 0
          ? {
              label: i18n.t("squads.reception.openMod"),
              onClick: () => {
                stopAsking();
                openModPage(only[0]);
              },
            }
          : undefined,
    },
  );
};

const refreshQuestion = () => {
  if (isAsking) showNeededFileChoices();
};

/** True when this copy's file selection was already tried and gave no files. */
export const awaitsSharedFileChoice = (
  shared: Pick<LoadoutMod, "remoteId" | "selectedFiles" | "selectedVpks">,
): boolean =>
  awaitsFileChoice(
    useNeedsFileChoice.getState().mods.get(shared.remoteId),
    shared,
  );

export const clearFileChoice = (remoteId: string): void => {
  const { mods } = useNeedsFileChoice.getState();
  if (!mods.has(remoteId)) return;
  const next = new Map(mods);
  next.delete(remoteId);
  useNeedsFileChoice.setState({ mods: next });
  refreshQuestion();
};

const setChoice = (remoteId: string, choice: FileChoice) => {
  const { mods, retrying } = useNeedsFileChoice.getState();
  const stillRetrying = new Set(retrying);
  stillRetrying.delete(remoteId);
  const next = new Map(mods).set(remoteId, choice);
  useNeedsFileChoice.setState({ mods: next, retrying: stillRetrying });
};

/**
 * A friend now sharing an untried file selection gets another try at a skin
 * that failed for want of files. A settled choice is dropped, and a failure to
 * put a skin on stands.
 */
export const retrySharedFileChoices = (
  offers: readonly Offer[],
  inLibrary: ReadonlySet<string>,
): void => {
  const { mods } = useNeedsFileChoice.getState();
  const retrying = new Set<string>();
  for (const { member, heroKey, mod } of offers) {
    const choice = mods.get(mod.remoteId);
    if (!choice) continue;
    if (isStaleChoice(choice, inLibrary.has(mod.remoteId))) {
      clearFileChoice(mod.remoteId);
      continue;
    }
    if (awaitsFileChoice(choice, mod)) continue;
    retrying.add(mod.remoteId);
    clearFailures(
      (failed) =>
        failed.memberId === member.memberId &&
        failed.heroKey === heroKey &&
        failed.remoteId === mod.remoteId,
    );
  }
  useNeedsFileChoice.setState({ retrying });
  refreshQuestion();
};

/** Leaves the skin undownloaded this session and tells the user. */
export const markNeedsFileChoice = (
  remoteId: string,
  modName: string,
  selectedFiles: readonly string[] | undefined,
): void => {
  const current = useNeedsFileChoice.getState().mods;
  if (awaitsFileChoice(current.get(remoteId), { selectedFiles })) return;
  setChoice(
    remoteId,
    withTriedSelection(
      current.get(remoteId),
      { kind: "files", name: modName },
      { selectedFiles },
    ),
  );
  logger
    .withMetadata({ remoteId })
    .info("A squad skin needs a file choice, so it is not downloaded");
  showNeededFileChoices();
};

/** A downloaded friend's skin whose VPKs no shared pick settles; the friend's row offers the choice. */
export const markNeedsVariantChoice = (
  remoteId: string,
  modName: string,
  tree: ModFileTree,
  shared: Pick<LoadoutMod, "selectedVpks">,
): void => {
  const current = useNeedsFileChoice.getState().mods.get(remoteId);
  if (awaitsFileChoice(current, shared)) return;
  setChoice(
    remoteId,
    withTriedSelection(
      current,
      { kind: "variant", name: modName, tree },
      shared,
    ),
  );
  logger
    .withMetadata({ remoteId })
    .info("A squad skin needs a choice between its VPKs, so it is left off");
};

/**
 * Keeps the user's pick for the next cycle and lets it try the skin again.
 * Not an answer: an ask member's skin still goes on only once accepted.
 */
export const chooseSharedVariant = (
  remoteId: string,
  tree: ModFileTree,
): void => {
  rememberChosenTree(remoteId, tree);
  clearFileChoice(remoteId);
  clearFailures((failed) => failed.remoteId === remoteId);
  void requestReception("change");
};
