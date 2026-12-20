import type { Squad } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { MemberRowList } from "./member-row-list";
import { SquadsEmpty } from "./squads-empty";
import { useSquadsSession } from "./squads-session-context";
import { SquadsOfferBanners } from "./squads-offer-banners";
import { SquadsReadyCard } from "./squads-ready-card";
import { SquadsYouCardFull } from "./squads-you-card-full";

/** The built-in server's one squad: the user's friends, with the You and readiness cards beside them. */
export const DmmFriendsView = ({ friendsSquad }: { friendsSquad: Squad }) => {
  const { t } = useTranslation();
  const { steamId } = useSquadsSession();
  const hasFriends = friendsSquad.members.some(
    (member) => member.steamId !== steamId,
  );

  return (
    <div className='grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]'>
      <div className='flex min-w-0 flex-col gap-3.5'>
        <SquadsOfferBanners />
        {hasFriends ? <MemberRowList squad={friendsSquad} /> : <SquadsEmpty />}
        {friendsSquad.friendsWithoutSteam ? (
          <p className='px-1 text-muted-foreground text-xs'>
            {t("squads.dmm.friendsWithoutSteam", {
              count: friendsSquad.friendsWithoutSteam,
            })}
          </p>
        ) : null}
      </div>
      <aside className='flex min-w-0 flex-col gap-3.5'>
        <SquadsYouCardFull squad={friendsSquad} />
        <SquadsReadyCard />
      </aside>
    </div>
  );
};
