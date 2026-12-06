import { normalizeHero, type Squad } from "@deadlock-mods/shared";
import { loadoutSkins } from "@/lib/squads/loadout-skins";
import { memberReception } from "@/lib/squads/member-reception";
import { isProposalAccepted, useSquadProposals } from "@/lib/squads/reception";
import { useModNames } from "@/lib/squads/use-mod-names";
import { usePersistedStore } from "@/lib/store";
import { SquadsOfferBanner } from "./squads-offer-banner";

const heroName = (heroKey: string) => normalizeHero(heroKey) ?? heroKey;

type SquadsOfferBannersProps = {
  squads: readonly Squad[];
  steamId: string;
};

export const SquadsOfferBanners = ({
  squads,
  steamId,
}: SquadsOfferBannersProps) => {
  const proposals = useSquadProposals((state) => state.proposals);
  const accepted = useSquadProposals((state) => state.accepted);
  const profileId = usePersistedStore((state) => state.activeProfileId);
  const records = usePersistedStore((state) => state.friendSkinRecords);
  const ownLoadout = squads
    .flatMap((squad) => squad.members)
    .find((member) => member.steamId === steamId)?.loadout?.loadout;
  const ownSkins = loadoutSkins(ownLoadout);
  const modName = useModNames(ownSkins.map(({ mod }) => mod.remoteId));

  const waiting = [
    ...new Set(proposals.map((proposal) => proposal.memberId)),
  ].flatMap(
    (memberId) =>
      memberReception({ profileId, memberId, records, proposals }).offered,
  );
  const open = waiting.filter(
    (proposal) => !isProposalAccepted(accepted, proposal),
  );
  if (open.length === 0) return null;

  const ownSkinOn = (heroKey: string) => {
    const skin = ownSkins.find((entry) => entry.hero === heroName(heroKey));
    return skin ? modName(skin.mod.remoteId) : null;
  };

  return (
    <div className='flex flex-col gap-3 empty:hidden'>
      {open.map((proposal) => (
        <SquadsOfferBanner
          key={proposal.key}
          ownSkin={ownSkinOn(proposal.heroKey)}
          proposal={proposal}
        />
      ))}
    </div>
  );
};
