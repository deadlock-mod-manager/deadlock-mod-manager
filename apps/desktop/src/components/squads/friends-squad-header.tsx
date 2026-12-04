import { useTranslation } from "react-i18next";

/** The DMM backend's one squad: the user's friends, added and removed from the friends panel. */
export const FriendsSquadHeader = ({
  friendCount,
}: {
  friendCount: number;
}) => {
  const { t } = useTranslation();
  return (
    <div className='flex flex-wrap items-start justify-between gap-2'>
      <div className='min-w-0 space-y-1'>
        <h3 className='truncate font-bold text-sm'>
          {t("squads.dmm.friendsSquad")}
        </h3>
        <p className='text-muted-foreground text-xs'>
          {t("squads.dmm.friendsCount", { count: friendCount })}
        </p>
      </div>
      <p className='max-w-xs text-muted-foreground text-xs'>
        {t("squads.dmm.manageFriends")}
      </p>
    </div>
  );
};
