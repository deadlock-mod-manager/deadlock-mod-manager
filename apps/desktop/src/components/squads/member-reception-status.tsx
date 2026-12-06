import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { memberReception } from "@/lib/squads/member-reception";
import {
  acceptProposal,
  ignoreProposal,
  isProposalAccepted,
  keepOwnSkin,
  useSquadProposals,
} from "@/lib/squads/reception";
import { usePersistedStore } from "@/lib/store";

/** The squad skins a member put on the active profile and the ones waiting for an answer. */
export const MemberReceptionStatus = ({ steamId }: { steamId: string }) => {
  const { t } = useTranslation();
  const activeProfileId = usePersistedStore((state) => state.activeProfileId);
  const records = usePersistedStore((state) => state.friendSkinRecords);
  const localMods = usePersistedStore((state) => state.localMods);
  const kept = usePersistedStore((state) => state.keepOwnSkinHeroes);
  const proposals = useSquadProposals((state) => state.proposals);
  const accepted = useSquadProposals((state) => state.accepted);

  const { placed, offered } = memberReception({
    profileId: activeProfileId,
    memberId: steamId,
    records,
    proposals,
  });
  if (placed.length === 0 && offered.length === 0) return null;

  const modName = (remoteId: string) =>
    localMods.find((mod) => mod.remoteId === remoteId)?.name ?? remoteId;
  const keepMine = (hero: string) =>
    kept.includes(hero) ? null : (
      <Button
        className='shrink-0'
        onClick={() => keepOwnSkin(hero)}
        size='sm'
        variant='ghost'>
        {t("squads.reception.keepMine", { hero })}
      </Button>
    );

  return (
    <ul className='flex flex-col gap-1.5 text-sm'>
      {placed.map((record) => (
        <li
          className='flex items-center gap-1.5'
          key={`${record.heroKey}:${record.placedRemoteId}`}>
          <HeroIcon hero={record.heroKey} />
          <span className='min-w-0 flex-1'>
            {t(
              record.swapPending
                ? "squads.reception.finishing"
                : "squads.reception.applied",
              { hero: record.heroKey, mod: modName(record.placedRemoteId) },
            )}
          </span>
          {keepMine(record.heroKey)}
        </li>
      ))}
      {offered.map((proposal) => {
        const answered = isProposalAccepted(accepted, proposal);
        return (
          <li className='flex items-center gap-2' key={proposal.key}>
            <HeroIcon hero={proposal.heroKey} />
            <div className='flex min-w-0 flex-1 flex-col'>
              <span>
                {t(
                  answered
                    ? "squads.reception.waiting"
                    : "squads.reception.offered",
                  { hero: proposal.heroKey, mod: proposal.modName },
                )}
              </span>
              {!answered && proposal.replacesOwnSkin && (
                <span className='text-muted-foreground text-xs'>
                  {t("squads.reception.replacesOwnSkin", {
                    hero: proposal.heroKey,
                  })}
                </span>
              )}
            </div>
            <div className='flex shrink-0 gap-2'>
              {!answered && (
                <>
                  <Button
                    onClick={() => acceptProposal(proposal)}
                    size='sm'
                    variant='outline'>
                    {t("squads.reception.install")}
                  </Button>
                  <Button
                    onClick={() => ignoreProposal(proposal)}
                    size='sm'
                    variant='ghost'>
                    {t("squads.reception.ignore")}
                  </Button>
                </>
              )}
              {keepMine(proposal.heroKey)}
            </div>
          </li>
        );
      })}
    </ul>
  );
};
