import type { AccountLink } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { useLinkedAccounts } from "@/hooks/use-linked-accounts";
import { useSteamPersona } from "@/lib/squads/steam-profile-lookup";
import { useFriendsMe } from "@/lib/squads/use-friends";
import { LinkedAccountRow } from "./linked-account-row";
import { NameSearchSwitch } from "./name-search-switch";

const linkOf = (links: AccountLink[], provider: AccountLink["provider"]) =>
  links.find((link) => link.provider === provider);

export const LinkedAccounts = ({ userName }: { userName: string }) => {
  const { t } = useTranslation();
  const accounts = useLinkedAccounts();
  const me = useFriendsMe().data;
  const discordUsername = me?.discordUsername;
  const links = accounts.data?.links ?? [];
  const steam = linkOf(links, "steam");
  const persona = useSteamPersona(steam?.accountId ?? null);

  if (accounts.isPending) return null;

  return (
    <section
      aria-labelledby='linked-accounts-title'
      className='flex flex-col gap-1 border-t pt-5'>
      <h3 className='font-semibold text-sm' id='linked-accounts-title'>
        {t("friends.accounts.title")}
      </h3>
      {accounts.isError ? (
        <p className='text-destructive text-xs' role='alert'>
          {t("friends.accounts.loadFailed")}
        </p>
      ) : (
        <ul className='flex flex-col'>
          {steam ? (
            <LinkedAccountRow detail={persona?.name} linked provider='steam' />
          ) : (
            <LinkedAccountRow linked={false} provider='steam' />
          )}
          {linkOf(links, "discord") ? (
            <LinkedAccountRow
              detail={discordUsername ? `@${discordUsername}` : undefined}
              linked
              provider='discord'
            />
          ) : (
            <LinkedAccountRow linked={false} provider='discord' />
          )}
          {linkOf(links, "github") && (
            <LinkedAccountRow linked provider='github' />
          )}
        </ul>
      )}
      {me && <NameSearchSwitch me={me} userName={userName} />}
    </section>
  );
};
