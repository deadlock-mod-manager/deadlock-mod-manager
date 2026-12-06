import type { Loadout } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { skinsNeedingFileChoice } from "@/lib/squads/file-choice";
import { loadoutSkins } from "@/lib/squads/loadout-skins";
import { memberReception } from "@/lib/squads/member-reception";
import {
  isProposalAccepted,
  useNeedsFileChoice,
  useSquadProposals,
} from "@/lib/squads/reception";
import { useModNames } from "@/lib/squads/use-mod-names";
import { usePersistedStore } from "@/lib/store";
import { MemberRowSkinChip } from "./member-row-skin-chip";
import type { SkinState } from "./member-row-types";
import { MemberSkinDownload } from "./member-skin-download";
import { SquadsEmptyMemberState } from "./squads-empty-member-state";

type MemberLoadoutProps = {
  memberId: string;
  loadout: Loadout;
};

/** A friend's shared skins, each with where it stands for the user; the row's details hold the actions. */
export const MemberLoadout = ({ memberId, loadout }: MemberLoadoutProps) => {
  const { t } = useTranslation();
  const needsFileChoice = useNeedsFileChoice((state) => state.mods);
  const localMods = usePersistedStore((state) => state.localMods);
  const activeProfileId = usePersistedStore((state) => state.activeProfileId);
  const records = usePersistedStore((state) => state.friendSkinRecords);
  const proposals = useSquadProposals((state) => state.proposals);
  const accepted = useSquadProposals((state) => state.accepted);
  const skins = loadoutSkins(loadout);
  const modName = useModNames(skins.map(({ mod }) => mod.remoteId));

  if (skins.length === 0) {
    return <SquadsEmptyMemberState reason='noSkinsForMains' />;
  }

  const { placed, offered } = memberReception({
    profileId: activeProfileId,
    memberId,
    records,
    proposals,
  });
  const inLibrary = new Set(localMods.map((mod) => mod.remoteId));
  const choosing = new Set(
    skinsNeedingFileChoice(
      skins.map(({ mod }) => mod),
      needsFileChoice,
      inLibrary,
    ),
  );
  const stateOf = (heroKey: string, remoteId: string): SkinState | null => {
    if (choosing.has(remoteId)) return "needsFiles";
    if (
      placed.some(
        (record) =>
          record.heroKey === heroKey && record.placedRemoteId === remoteId,
      )
    ) {
      return "onHero";
    }
    const proposal = offered.find(
      (entry) => entry.heroKey === heroKey && entry.remoteId === remoteId,
    );
    if (!proposal) return null;
    return isProposalAccepted(accepted, proposal) ? "goingOn" : "waiting";
  };
  return (
    <ul className='flex min-w-0 flex-col gap-1'>
      {skins.map(({ heroKey, mod }) => {
        const state = stateOf(heroKey, mod.remoteId);
        return (
          <li
            className='flex min-w-0 flex-col gap-0.5'
            key={`${heroKey}:${mod.remoteId}`}>
            <div className='flex min-w-0 items-center gap-1.5 text-xs'>
              <span className='shrink-0 font-semibold'>{heroKey}</span>
              <span className='min-w-0 truncate text-muted-foreground'>
                {modName(mod.remoteId) ?? t("squads.member.unknownSkin")}
              </span>
              {state && <MemberRowSkinChip state={state} />}
            </div>
            <MemberSkinDownload remoteId={mod.remoteId} />
          </li>
        );
      })}
    </ul>
  );
};
