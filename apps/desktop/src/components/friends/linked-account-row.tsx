import type { LinkableProvider } from "@deadlock-mods/shared/auth";
import {
  DiscordLogoIcon,
  GithubLogoIcon,
  type Icon,
  SteamLogoIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { ACCOUNT_PROVIDER_NAMES } from "@/lib/auth/account-provider-names";
import { AccountLinkAction } from "./account-link-action";

type ShownProvider = keyof typeof ACCOUNT_PROVIDER_NAMES;

const ICONS = {
  steam: SteamLogoIcon,
  discord: DiscordLogoIcon,
  github: GithubLogoIcon,
} as const satisfies Record<ShownProvider, Icon>;

type LinkedAccountRowProps =
  | { provider: ShownProvider; linked: true; detail?: string }
  | { provider: LinkableProvider; linked: false };

export const LinkedAccountRow = (props: LinkedAccountRowProps) => {
  const { t } = useTranslation();
  const ProviderIcon = ICONS[props.provider];
  const name = ACCOUNT_PROVIDER_NAMES[props.provider];

  return (
    <li className='flex min-h-10 items-center gap-3 py-1.5'>
      <ProviderIcon aria-hidden className='size-5 shrink-0' />
      <div className='min-w-0 flex-1'>
        <p className='truncate font-medium text-sm'>{name}</p>
        {props.linked && props.detail && (
          <p className='truncate text-muted-foreground text-xs'>
            {props.detail}
          </p>
        )}
      </div>
      {props.linked ? (
        <span className='shrink-0 text-muted-foreground text-xs'>
          {t("friends.accounts.linked")}
        </span>
      ) : (
        <AccountLinkAction
          accessibleLabel={t("friends.accounts.linkProvider", {
            provider: name,
          })}
          label={t("friends.accounts.link")}
          provider={props.provider}
        />
      )}
    </li>
  );
};
