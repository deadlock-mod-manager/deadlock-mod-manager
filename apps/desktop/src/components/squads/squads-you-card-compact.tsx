import type { Squad } from "@deadlock-mods/shared";
import { MainHeroSkinButtons } from "./main-hero-skin-buttons";
import { MemberRowSelfAvatar } from "./member-row-self-avatar";
import { SquadsCard } from "./squads-card";
import { useSquadsSession } from "./squads-session-context";
import { SquadsReadyCardSummary } from "./squads-ready-card-summary";
import { SquadsYouCardActions } from "./squads-you-card-actions";
import { useSquadsYou } from "./use-squads-you";

/** The You card on a custom server shows what this squad receives. */
export const SquadsYouCardCompact = ({ squad }: { squad: Squad }) => {
  const { steamId } = useSquadsSession();
  const { name, status, shared, skinName } = useSquadsYou(squad, {
    compact: true,
  });

  return (
    <SquadsCard border='foreground' padding='compact' stacked>
      <header className='flex items-center gap-2.5'>
        <MemberRowSelfAvatar name={name} steamId={steamId} />
        <div className='flex min-w-0 flex-1 flex-col gap-px'>
          <h2 className='font-bold text-[13px] leading-[1.2]'>{status}</h2>
          {shared.length > 0 && (
            <p className='text-muted-foreground text-xs leading-[1.45]'>
              {shared.map(({ mod }) => skinName(mod.remoteId)).join(", ")}
            </p>
          )}
        </div>
      </header>
      <MainHeroSkinButtons />
      <SquadsYouCardActions />
      <SquadsReadyCardSummary />
    </SquadsCard>
  );
};
