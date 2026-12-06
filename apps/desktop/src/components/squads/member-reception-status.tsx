import type { Loadout } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  CheckCircleIcon,
  ClockIcon,
  DownloadSimpleIcon,
  FilesIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { isDownloadComplete } from "@/lib/download/status";
import { skinDownload } from "@/lib/squads/download-progress";
import { skinsNeedingFileChoice } from "@/lib/squads/file-choice";
import { useNeedsFileChoice } from "@/lib/squads/file-choice-store";
import { loadoutSkins } from "@/lib/squads/loadout-skins";
import { dismissFriendSkin } from "@/lib/squads/proposals";
import type { ProvenanceRecord } from "@/lib/squads/provenance";
import { requestReception } from "@/lib/squads/reception";
import { useOpenOffers } from "@/lib/squads/use-open-offers";
import { usePersistedStore } from "@/lib/store";
import { ChooseSharedVariantButton } from "./choose-shared-variant-button";
import { MemberReceptionLine } from "./member-reception-line";
import { MemberReceptionOfferLine } from "./member-reception-offer-line";
import { squadButtonVariants } from "./squad-button-variants";

type MemberReceptionStatusProps = {
  steamId: string;
  /** The member's shared loadout; adds a line for each skin that waits on a file choice. */
  loadout?: Loadout;
  /** Names the friend in the file choice dialog. */
  memberName?: string;
};

const takeOff = (record: ProvenanceRecord) => {
  dismissFriendSkin({ ...record, remoteId: record.placedRemoteId });
  void requestReception("change");
};

/** One line per friend skin: offered, downloading, waiting for the next launch, on, or waiting on a file choice. */
export const MemberReceptionStatus = ({
  steamId,
  loadout,
  memberName,
}: MemberReceptionStatusProps) => {
  const { t } = useTranslation();
  const activeProfileId = usePersistedStore((state) => state.activeProfileId);
  const records = usePersistedStore((state) => state.friendSkinRecords);
  const localMods = usePersistedStore((state) => state.localMods);
  const modProgress = usePersistedStore((state) => state.modProgress);
  const fileChoices = useNeedsFileChoice((state) => state.mods);
  const offers = useOpenOffers(steamId);

  const placed = records.filter(
    (record) =>
      record.profileId === activeProfileId && record.memberId === steamId,
  );
  const inLibrary = new Set(localMods.map((mod) => mod.remoteId));
  const choosing = loadoutSkins(loadout).flatMap(({ heroKey, mod }) => {
    const choice = fileChoices.get(mod.remoteId);
    const waiting =
      skinsNeedingFileChoice([mod], fileChoices, inLibrary).length > 0;
    return choice && waiting
      ? [{ heroKey, remoteId: mod.remoteId, choice }]
      : [];
  });
  const answered = offers.filter((offer) => offer.status !== "snoozed");
  if (placed.length === 0 && answered.length === 0 && choosing.length === 0) {
    return null;
  }

  const localMod = (remoteId: string) =>
    localMods.find((mod) => mod.remoteId === remoteId);
  const modName = (remoteId: string) => localMod(remoteId)?.name ?? remoteId;

  return (
    <ul className='flex flex-col divide-y divide-white/[0.06]'>
      {answered.map((offer) => {
        if (offer.status === "offered") {
          return <MemberReceptionOfferLine key={offer.id} offer={offer} />;
        }
        const mod = localMod(offer.remoteId);
        const names = { hero: offer.heroKey, mod: offer.modName };
        if (mod && isDownloadComplete(mod.status)) {
          return (
            <MemberReceptionLine
              icon={<ClockIcon />}
              key={offer.id}
              line={t("squads.states.status.nextLaunch.downloaded", names)}
              title={t("squads.states.status.nextLaunch.title")}
              tone='pending'
            />
          );
        }
        const percent = Math.floor(
          skinDownload(mod, modProgress[offer.remoteId]?.percentage).percent,
        );
        return (
          <MemberReceptionLine
            icon={<DownloadSimpleIcon />}
            key={offer.id}
            line={t("squads.states.status.downloading.line", {
              ...names,
              percent,
            })}
            progress={percent}
            title={t("squads.states.status.downloading.title")}
            tone='info'
          />
        );
      })}
      {placed.map((record) => {
        const names = {
          hero: record.heroKey,
          mod: modName(record.placedRemoteId),
        };
        const key = `${record.heroKey}:${record.placedRemoteId}`;
        return record.state !== "settled" ? (
          <MemberReceptionLine
            icon={<ClockIcon />}
            key={key}
            line={t("squads.states.status.nextLaunch.finishing", names)}
            title={t("squads.states.status.nextLaunch.title")}
            tone='pending'
          />
        ) : (
          <MemberReceptionLine
            actions={
              <Button
                className={squadButtonVariants({
                  size: "line",
                  variant: "outline",
                })}
                onClick={() => takeOff(record)}
                size='sm'
                variant='outline'>
                {t("squads.states.status.on.takeOff")}
              </Button>
            }
            icon={<CheckCircleIcon />}
            key={key}
            line={t("squads.states.status.on.line", names)}
            title={t("squads.states.status.on.title")}
            tone='success'
          />
        );
      })}
      {choosing.map(({ heroKey, remoteId, choice }) => (
        <MemberReceptionLine
          actions={
            choice.kind === "variant" ? (
              <ChooseSharedVariantButton
                className={squadButtonVariants({
                  size: "line",
                  variant: "outline",
                })}
                memberName={memberName}
                modName={choice.name}
                remoteId={remoteId}
                tree={choice.tree}
                variant='outline'
              />
            ) : (
              <Button
                asChild
                className={squadButtonVariants({
                  size: "line",
                  variant: "outline",
                })}
                size='sm'
                variant='outline'>
                <Link to={`/mods/${remoteId}`}>
                  {t("squads.states.status.fileChoice.choose")}
                </Link>
              </Button>
            )
          }
          icon={<FilesIcon />}
          key={remoteId}
          line={t("squads.states.status.fileChoice.line", {
            hero: heroKey,
            mod: choice.name,
          })}
          title={t("squads.states.status.fileChoice.title")}
          tone='primary'
        />
      ))}
    </ul>
  );
};
