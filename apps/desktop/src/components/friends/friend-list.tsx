import type { FriendV3 } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { FriendRow } from "./friend-row";
import { FriendsEmpty } from "./friends-empty";

type FriendGroup = "inGame" | "online" | "offline";

const groupOf = (friend: FriendV3): FriendGroup =>
  friend.inGame ? "inGame" : friend.online ? "online" : "offline";

const GROUPS: readonly FriendGroup[] = ["inGame", "online", "offline"];

export const FriendList = ({ friends }: { friends: readonly FriendV3[] }) => {
  const { t } = useTranslation();

  if (friends.length === 0) return <FriendsEmpty />;

  return (
    <div className='flex flex-col gap-4'>
      {GROUPS.map((group) => {
        const members = friends.filter((friend) => groupOf(friend) === group);
        if (members.length === 0) return null;
        return (
          <section aria-labelledby={`friends-group-${group}`} key={group}>
            <h3
              className='font-semibold text-muted-foreground text-xs uppercase tracking-wide'
              id={`friends-group-${group}`}>
              {t(`friends.groups.${group}`, { count: members.length })}
            </h3>
            <ul className='divide-y'>
              {members.map((friend) => (
                <FriendRow friend={friend} key={friend.userId} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
};
