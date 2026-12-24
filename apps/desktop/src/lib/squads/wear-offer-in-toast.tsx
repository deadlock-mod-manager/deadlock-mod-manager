import { toast } from "@deadlock-mods/ui/components/sonner";
import { OfferToastCover } from "@/components/squads/offer-toast-cover";
import {
  isDownloadComplete,
  isDownloadFailed,
  isDownloadRunning,
} from "@/lib/download/status";
import i18n from "@/lib/i18n";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import { skinDownload } from "./download-progress";
import { isStaleChoice } from "./file-choice";
import { showNeededFileChoices, useNeedsFileChoice } from "./file-choice-store";
import {
  acceptProposal,
  type SquadProposal,
  useSquadProposals,
} from "./proposals";
import { requestReception } from "./reception";

/** How far the cover fills while working. The outcome fills or drains the rest. */
const WORKING_SHARE = 0.85;

const localModOf = (remoteId: string) =>
  findLocalMod(usePersistedStore.getState().localMods, remoteId);

const isDownloading = (remoteId: string) => {
  const mod = localModOf(remoteId);
  return mod !== undefined && isDownloadRunning(mod.status);
};

/** Resolves once the download finished, failed, paused or left the library. */
const followDownload = (
  remoteId: string,
  onPercent: (percent: number) => void,
) =>
  new Promise<void>((resolve) => {
    let shown = -1;
    const check = () => {
      if (!isDownloading(remoteId)) {
        unsubscribe();
        resolve();
        return;
      }
      const progress = usePersistedStore.getState().modProgress[remoteId];
      const percent = Math.round(
        skinDownload(localModOf(remoteId), progress?.percentage).percent,
      );
      if (percent === shown) return;
      shown = percent;
      onPercent(percent);
    };
    const unsubscribe = usePersistedStore.subscribe(check);
    check();
  });

const isWorn = (offer: SquadProposal) =>
  usePersistedStore
    .getState()
    .friendSkinRecords.some(
      (record) =>
        record.profileId === offer.profileId &&
        record.memberId === offer.memberId &&
        record.heroKey === offer.heroKey &&
        record.placedRemoteId === offer.remoteId &&
        record.state === "settled",
    );

const showOutcome = (offer: SquadProposal) => {
  const { id, remoteId, heroKey: hero, modName: mod } = offer;
  const names = { hero, mod };
  const off = <OfferToastCover mod={offer.mod} on={0} />;

  if (isWorn(offer)) {
    toast.success(i18n.t("skins.nowWears", names), {
      id,
      icon: (
        <OfferToastCover
          from={WORKING_SHARE}
          mod={offer.mod}
          on={1}
          outcome='success'
        />
      ),
    });
    return;
  }

  const localMod = localModOf(remoteId);
  const choice = useNeedsFileChoice.getState().mods.get(remoteId);
  if (choice && !isStaleChoice(choice, localMod !== undefined)) {
    if (choice.kind === "files") {
      toast.dismiss(id);
      showNeededFileChoices();
      return;
    }
    toast.warning(i18n.t("squads.states.status.fileChoice.title"), {
      id,
      description: i18n.t("squads.states.status.fileChoice.line", names),
      icon: <OfferToastCover mod={offer.mod} on={0} outcome='warning' />,
    });
    return;
  }

  const status = useSquadProposals.getState().proposals.get(id)?.status;
  if (status === "failed") {
    toast.error(i18n.t("squads.offer.wearFailed", { mod }), {
      id,
      icon: (
        <OfferToastCover
          from={WORKING_SHARE}
          mod={offer.mod}
          on={0}
          outcome='error'
        />
      ),
    });
    return;
  }
  if (
    status !== "accepted" ||
    usePersistedStore.getState().activeProfileId !== offer.profileId
  ) {
    toast.dismiss(id);
    return;
  }
  if (localMod && isDownloadFailed(localMod.status)) {
    // A cancelled download ends in the same status, so this can't call it a failure.
    toast.info(i18n.t("squads.offer.notDownloaded", { mod }), {
      id,
      icon: off,
    });
    return;
  }
  toast.info(i18n.t("squads.states.status.nextLaunch.title"), {
    id,
    description: i18n.t(
      localMod && isDownloadComplete(localMod.status)
        ? "squads.states.status.nextLaunch.downloaded"
        : "squads.offer.stillDownloads",
      names,
    ),
    icon: off,
  });
};

/** Accepts the offer and follows the skin until it is on, or until it has to wait for later, in the offer's own toast. */
export const wearOfferInToast = async (offer: SquadProposal): Promise<void> => {
  const { id, remoteId, modName: mod } = offer;
  const showWorking = (percent?: number) => {
    const progress = percent === undefined ? undefined : percent / 100;
    toast.loading(i18n.t("squads.offer.puttingOn", { mod }), {
      id,
      description:
        percent === undefined
          ? undefined
          : i18n.t("downloads.downloadingPercent", { percent }),
      icon: (
        <OfferToastCover mod={offer.mod} on={(progress ?? 0) * WORKING_SHARE} />
      ),
      progress,
    });
  };

  showWorking();
  acceptProposal(offer);
  // Joins the cycle the answer just asked for.
  await requestReception("accept");
  if (isDownloading(remoteId)) {
    await followDownload(remoteId, showWorking);
    await requestReception("change");
  }
  showOutcome(offer);
};
