import type { SquadMember } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { memberLabel } from "@/lib/squads/member-label";
import { SteamFriendAvatar } from "./steam-friend-avatar";

const MAX_AVATARS = 5;

type SquadPickUsersProps = {
  usedBy: readonly string[];
  members: readonly SquadMember[];
  steamId: string;
};

/** The members using a pick, the user first as "You". */
export const SquadPickUsers = ({
  usedBy,
  members,
  steamId,
}: SquadPickUsersProps) => {
  const { t } = useTranslation();
  if (usedBy.length === 0) {
    return (
      <p className='text-muted-foreground text-xs'>
        {t("squads.picks.usedByNobody")}
      </p>
    );
  }

  const users = [...usedBy]
    .sort((a, b) => Number(b === steamId) - Number(a === steamId))
    .map((id) => ({
      id,
      name: memberLabel(
        members.find((member) => member.steamId === id) ?? {
          steamId: id,
          displayName: null,
        },
      ),
    }));
  const names = users.map((user) =>
    user.id === steamId ? t("squads.picks.you") : user.name,
  );

  return (
    <div className='flex items-center gap-1.5'>
      <div aria-hidden className='-space-x-1 flex'>
        {users.slice(0, MAX_AVATARS).map((user) => (
          <SteamFriendAvatar
            className='size-5 border border-background'
            key={user.id}
            name={user.name}
          />
        ))}
      </div>
      <p className='text-muted-foreground text-xs'>
        {t("squads.picks.usedBy", { names: names.join(", ") })}
      </p>
    </div>
  );
};
