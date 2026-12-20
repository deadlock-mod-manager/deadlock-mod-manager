import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@deadlock-mods/ui/components/avatar";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import { Check, ChevronsUpDown, User } from "@deadlock-mods/ui/icons";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useSteamProfiles } from "@/hooks/use-player-stats";
import type { SteamAccount } from "@/hooks/use-steam-accounts";
import type { SteamProfile } from "@/lib/stats/api";
import { cn } from "@/lib/utils";

export const accountDisplayName = (
  profile: SteamProfile | null,
  account: SteamAccount | null,
) => profile?.personaname ?? account?.personaName ?? account?.accountName ?? "";

export const PlayerAvatar = ({
  profile,
  name,
  className,
}: {
  profile: SteamProfile | null | undefined;
  name: string;
  className?: string;
}) => (
  <Avatar className={cn("h-11 w-11", className)}>
    {profile?.avatarfull && <AvatarImage alt={name} src={profile.avatarfull} />}
    {/* deadlock-api has no Steam profile for some accounts, so this is what
        most new players see; the ring keeps it reading as an avatar. */}
    <AvatarFallback className='border border-border/60 bg-secondary text-muted-foreground'>
      <User className='h-1/2 w-1/2' />
    </AvatarFallback>
  </Avatar>
);

interface AccountMenuProps {
  accounts: SteamAccount[];
  account: SteamAccount | null;
  profile: SteamProfile | null;
  onSelectAccount: (accountId: number) => void;
}

export const AccountMenu = ({
  accounts,
  account,
  profile,
  onSelectAccount,
}: AccountMenuProps) => {
  const { t } = useTranslation();
  const name = accountDisplayName(profile, account);
  const accountIds = useMemo(
    () =>
      accounts.length > 1
        ? accounts.map((candidate) => candidate.accountId)
        : [],
    [accounts],
  );
  const profiles = useSteamProfiles(accountIds);
  const identity = (
    <>
      <PlayerAvatar className='h-6 w-6' name={name} profile={profile} />
      <span className='max-w-40 truncate font-semibold text-[13px]'>
        {name || t("stats.unknownPlayer")}
      </span>
    </>
  );

  if (accounts.length < 2) {
    return <div className='flex h-8 items-center gap-2'>{identity}</div>;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          className='h-8 gap-2 rounded-lg pr-2 pl-1 data-[state=open]:bg-secondary'
          title={t("stats.switchAccount")}
          variant='ghost'>
          {identity}
          <ChevronsUpDown className='h-3.5 w-3.5 text-muted-foreground' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='w-72 p-1.5'>
        <DropdownMenuLabel className='px-2.5 pt-1.5 pb-2 font-medium text-muted-foreground text-xs'>
          {t("stats.steamAccounts")}
        </DropdownMenuLabel>
        <div className='max-h-[22rem] overflow-y-auto'>
          {accounts.map((candidate) => {
            const candidateProfile = profiles.get(candidate.accountId);
            const candidateName = accountDisplayName(
              candidateProfile ?? null,
              candidate,
            );
            return (
              <DropdownMenuItem
                className='gap-3 rounded-md px-2.5 py-2'
                key={candidate.accountId}
                onClick={() => onSelectAccount(candidate.accountId)}>
                <PlayerAvatar
                  className='h-7 w-7'
                  name={candidateName}
                  profile={candidateProfile}
                />
                <span className='min-w-0 flex-1 truncate font-medium'>
                  {candidateName}
                </span>
                {candidate.isActive && (
                  <span className='shrink-0 text-[11px] text-muted-foreground'>
                    {t("stats.signedIn")}
                  </span>
                )}
                <Check
                  className={cn(
                    "h-4 w-4 shrink-0 text-primary",
                    candidate.accountId !== account?.accountId && "invisible",
                  )}
                />
              </DropdownMenuItem>
            );
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
