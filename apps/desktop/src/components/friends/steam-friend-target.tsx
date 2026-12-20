import { useTranslation } from "react-i18next";
import { SteamFriendAvatar } from "@/components/squads/steam-friend-avatar";
import { useSteamPersona } from "@/lib/squads/steam-profile-lookup";
import { FriendTargetItem } from "./friend-target-item";

type SteamFriendTargetProps = {
  steamId: string;
  onSelect: () => void;
};

export const SteamFriendTarget = ({
  steamId,
  onSelect,
}: SteamFriendTargetProps) => {
  const { t } = useTranslation();
  const persona = useSteamPersona(steamId);
  const name = persona?.name ?? t("friends.add.steamUser");

  return (
    <FriendTargetItem
      detail={steamId}
      icon={
        <SteamFriendAvatar
          avatarUrl={persona?.avatarUrl}
          className='size-7'
          name={name}
        />
      }
      name={name}
      onSelect={onSelect}
      trailing={t("friends.add.send")}
      value={`steam-${steamId}`}
    />
  );
};
