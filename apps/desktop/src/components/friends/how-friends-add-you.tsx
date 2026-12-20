import type { FriendsMeV3 } from "@deadlock-mods/shared";
import { DiscordLogoIcon, SteamLogoIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { CopyIdentifierRow } from "./copy-identifier-row";

const STEAM_PROFILE_URL = "https://steamcommunity.com/profiles/";

/** Copying a Discord ID from Discord needs Developer Mode, so a Discord-only user is only addable through this. */
export const HowFriendsAddYou = ({ me }: { me: FriendsMeV3 }) => {
  const { t } = useTranslation();
  const discord = me.discordUsername ? `@${me.discordUsername}` : me.discordId;

  return (
    <section
      aria-labelledby='how-friends-add-you-title'
      className='flex flex-col gap-1'>
      <h3 className='font-semibold text-sm' id='how-friends-add-you-title'>
        {t("friends.howToAdd.title")}
      </h3>
      {me.steamId === null && discord === null ? (
        <p className='text-muted-foreground text-xs'>
          {t("friends.howToAdd.none")}
        </p>
      ) : (
        <ul className='flex flex-col'>
          {me.steamId !== null && (
            <CopyIdentifierRow
              icon={SteamLogoIcon}
              label={t("friends.howToAdd.steam")}
              value={`${STEAM_PROFILE_URL}${me.steamId}`}
            />
          )}
          {discord !== null && (
            <CopyIdentifierRow
              icon={DiscordLogoIcon}
              label={t("friends.howToAdd.discord")}
              value={discord}
            />
          )}
        </ul>
      )}
    </section>
  );
};
