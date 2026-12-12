import type { Squad } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { memberMains } from "@/lib/squads/member-mains";
import { usePersistedStore } from "@/lib/store";
import { MemberRowSelfAvatar } from "./member-row-self-avatar";
import { SquadsCard } from "./squads-card";
import { useSquadsSession } from "./squads-session-context";
import { SquadsYouCardActions } from "./squads-you-card-actions";
import { SquadsYouCardMain } from "./squads-you-card-main";
import { useSquadsYou } from "./use-squads-you";

/** The You card of the built-in server: the user's mains, each with the skin friends get on it. */
export const SquadsYouCardFull = ({ squad }: { squad: Squad }) => {
  const { t } = useTranslation();
  const { steamId } = useSquadsSession();
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const mainPriorities = usePersistedStore((state) => state.mainPriorities);
  const { name, status, shared, skinName } = useSquadsYou(squad, {
    compact: false,
  });

  return (
    <SquadsCard border='foreground' padding='compact' stacked>
      <header className='flex items-center gap-2.5'>
        <MemberRowSelfAvatar name={name} steamId={steamId} />
        <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
          <h2 className='truncate font-semibold text-sm leading-[18px]'>
            {name}
          </h2>
          <p className='text-muted-foreground text-xs'>{status}</p>
        </div>
      </header>
      {mainHeroes.length > 0 ? (
        <ul className='flex flex-col gap-3'>
          {memberMains(mainHeroes, mainPriorities).map(({ hero, tier }) => (
            <SquadsYouCardMain
              hero={hero}
              key={hero}
              skins={shared
                .filter((skin) => skin.hero === hero)
                .map(({ mod }) => skinName(mod.remoteId))}
              tier={tier}
            />
          ))}
        </ul>
      ) : (
        <p className='text-muted-foreground text-xs'>
          {t("friends.myHeroes.noMains")}
        </p>
      )}
      <SquadsYouCardActions />
      <p className='text-muted-foreground text-xs leading-[1.45]'>
        {t("squads.home.you.helper")}
      </p>
    </SquadsCard>
  );
};
