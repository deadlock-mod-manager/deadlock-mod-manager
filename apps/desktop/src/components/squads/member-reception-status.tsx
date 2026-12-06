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
import { loadoutSkins } from "@/lib/squads/loadout-skins";
import { memberReception } from "@/lib/squads/member-reception";
import type { ProvenanceRecord } from "@/lib/squads/provenance";
import {
  isProposalAccepted,
  requestReception,
  useNeedsFileChoice,
  useSquadProposals,
} from "@/lib/squads/reception";
import { dismissedKey } from "@/lib/squads/reconcile";
import { usePersistedStore } from "@/lib/store";
import { ChooseSharedVariantButton } from "./choose-shared-variant-button";
import { MemberReceptionLine } from "./member-reception-line";
import { MemberReceptionOfferLine } from "./member-reception-offer-line";
import { RECEPTION_LINE_BUTTON } from "./prompt-button-classes";

type MemberReceptionStatusProps = {
  steamId: string;
  /** The member's shared loadout; adds a line for each skin that waits on a file choice. */
  loadout?: Loadout;
  /** Names the friend in the file choice dialog. */
  memberName?: string;
};

const takeOff = (record: ProvenanceRecord) => {
  usePersistedStore
    .getState()
    .dismissFriendSkin(
      dismissedKey(record.memberId, record.heroKey, record.placedRemoteId),
    );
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
  const proposals = useSquadProposals((state) => state.proposals);
  const accepted = useSquadProposals((state) => state.accepted);
  const fileChoices = useNeedsFileChoice((state) => state.mods);

  const { placed, offered } = memberReception({
    profileId: activeProfileId,
    memberId: steamId,
    records,
    proposals,
  });
  const inLibrary = new Set(localMods.map((mod) => mod.remoteId));
  const choosing = loadoutSkins(loadout).flatMap(({ heroKey, mod }) => {
    const choice = fileChoices.get(mod.remoteId);
    const waiting =
      skinsNeedingFileChoice([mod], fileChoices, inLibrary).length > 0;
    return choice && waiting
      ? [{ heroKey, remoteId: mod.remoteId, choice }]
      : [];
  });
  if (placed.length === 0 && offered.length === 0 && choosing.length === 0) {
    return null;
  }

  const localMod = (remoteId: string) =>
    localMods.find((mod) => mod.remoteId === remoteId);
  const modName = (remoteId: string) => localMod(remoteId)?.name ?? remoteId;

  return (
    <ul className='flex flex-col divide-y divide-white/[0.06]'>
      {offered.map((proposal) => {
        if (!isProposalAccepted(accepted, proposal)) {
          return (
            <MemberReceptionOfferLine key={proposal.key} proposal={proposal} />
          );
        }
        const mod = localMod(proposal.remoteId);
        const names = { hero: proposal.heroKey, mod: proposal.modName };
        if (mod && isDownloadComplete(mod.status)) {
          return (
            <MemberReceptionLine
              icon={<ClockIcon />}
              key={proposal.key}
              line={t("squads.redesign.f.status.nextLaunch.downloaded", names)}
              title={t("squads.redesign.f.status.nextLaunch.title")}
              tone='pending'
            />
          );
        }
        const percent = Math.floor(
          skinDownload(mod, modProgress[proposal.remoteId]?.percentage).percent,
        );
        return (
          <MemberReceptionLine
            icon={<DownloadSimpleIcon />}
            key={proposal.key}
            line={t("squads.redesign.f.status.downloading.line", {
              ...names,
              percent,
            })}
            progress={percent}
            title={t("squads.redesign.f.status.downloading.title")}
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
        return record.swapPending ? (
          <MemberReceptionLine
            icon={<ClockIcon />}
            key={key}
            line={t("squads.redesign.f.status.nextLaunch.finishing", names)}
            title={t("squads.redesign.f.status.nextLaunch.title")}
            tone='pending'
          />
        ) : (
          <MemberReceptionLine
            actions={
              <Button
                className={RECEPTION_LINE_BUTTON.outline}
                onClick={() => takeOff(record)}
                size='sm'
                variant='outline'>
                {t("squads.redesign.f.status.on.takeOff")}
              </Button>
            }
            icon={<CheckCircleIcon />}
            key={key}
            line={t("squads.redesign.f.status.on.line", names)}
            title={t("squads.redesign.f.status.on.title")}
            tone='success'
          />
        );
      })}
      {choosing.map(({ heroKey, remoteId, choice }) => (
        <MemberReceptionLine
          actions={
            choice.kind === "variant" ? (
              <ChooseSharedVariantButton
                className={RECEPTION_LINE_BUTTON.outline}
                memberName={memberName}
                modName={choice.name}
                remoteId={remoteId}
                tree={choice.tree}
                variant='outline'
              />
            ) : (
              <Button
                asChild
                className={RECEPTION_LINE_BUTTON.outline}
                size='sm'
                variant='outline'>
                <Link to={`/mods/${remoteId}`}>
                  {t("squads.redesign.f.status.fileChoice.choose")}
                </Link>
              </Button>
            )
          }
          icon={<FilesIcon />}
          key={remoteId}
          line={t("squads.redesign.f.status.fileChoice.line", {
            hero: heroKey,
            mod: choice.name,
          })}
          title={t("squads.redesign.f.status.fileChoice.title")}
          tone='primary'
        />
      ))}
    </ul>
  );
};
