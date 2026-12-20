import { Button } from "@deadlock-mods/ui/components/button";
import { GearSixIcon, UserPlusIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FriendsSheet } from "@/components/friends/friends-sheet";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import type { SyncServerStatus } from "@/lib/sync/server-status";
import type { OnlineFriends } from "./online-friends";
import { RecheckServerButton } from "./recheck-server-button";
import { ShareSkinsSwitch } from "./share-skins-switch";
import { SquadSettingsSheet } from "./squad-settings-sheet";
import { useSquadsSession } from "./squads-session-context";
import PageHeading from "@/components/shared/page-heading";

const DOT_CLASS = {
  checking: "bg-muted-foreground/40",
  connected: "bg-signal-good",
  unreachable: "bg-destructive",
  notASyncServer: "bg-destructive",
  incompatibleProtocol: "bg-destructive",
} satisfies Record<SyncServerStatus, string>;

const HEADER_BUTTON_CLASS = "px-3.5 font-semibold shadow-none";

type SquadsHeaderProps = {
  host: string;
  connection: SyncServerStatus;
  onlineFriends?: OnlineFriends | null;
};

export const SquadsHeader = ({
  host,
  connection,
  onlineFriends,
}: SquadsHeaderProps) => {
  const { t } = useTranslation();
  const { serverOrigin } = useSquadsSession();
  const { user, logout } = useAuth();
  const dmm = isDmmSquadsOrigin(serverOrigin);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [friendsOpen, setFriendsOpen] = useState(false);

  const status =
    connection === "connected"
      ? dmm
        ? t("squads.home.header.connectedDmm")
        : t("squads.home.header.connectedOwn", { host })
      : t("squads.home.header.status", {
          status: t(`squads.server.${connection}`),
          host,
        });

  return (
    <div className='flex flex-wrap items-end justify-between gap-x-6 gap-y-3'>
      <div className='flex min-w-0 flex-col gap-1.5'>
        <PageHeading className='leading-8'>
          {t("squads.page.title")}
        </PageHeading>
        <div className='flex min-h-5 min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted-foreground'>
          <p className='flex min-w-0 items-center gap-2.5' role='status'>
            <span
              aria-hidden='true'
              className={cn(
                "size-[7px] shrink-0 rounded-full",
                DOT_CLASS[connection],
              )}
            />
            <span className='truncate' title={host}>
              {status}
            </span>
          </p>
          {onlineFriends && (
            <p>
              {t(
                onlineFriends.playing > 0
                  ? dmm
                    ? "squads.header.friendsOnlinePlaying"
                    : "squads.home.header.membersOnlinePlaying"
                  : dmm
                    ? "squads.header.friendsOnline"
                    : "squads.home.header.membersOnline",
                {
                  online: onlineFriends.online,
                  playing: onlineFriends.playing,
                  count: onlineFriends.total,
                },
              )}
            </p>
          )}
          <RecheckServerButton />
        </div>
      </div>
      <div className='ml-auto flex flex-wrap items-center justify-end gap-2.5'>
        <ShareSkinsSwitch />
        {dmm && user && (
          <Button
            className={HEADER_BUTTON_CLASS}
            icon={<UserPlusIcon />}
            onClick={() => setFriendsOpen(true)}
            variant='outline'>
            {t("squads.home.header.addFriends")}
          </Button>
        )}
        <Button
          className={HEADER_BUTTON_CLASS}
          icon={<GearSixIcon />}
          onClick={() => setSettingsOpen(true)}
          variant='outline'>
          {t("squads.home.header.settings")}
        </Button>
      </div>
      <SquadSettingsSheet onOpenChange={setSettingsOpen} open={settingsOpen} />
      {dmm && user && (
        <FriendsSheet
          onOpenChange={setFriendsOpen}
          onSignOut={() => {
            setFriendsOpen(false);
            void logout();
          }}
          avatarUrl={user.picture}
          open={friendsOpen}
          userName={user.name ?? user.email ?? ""}
        />
      )}
    </div>
  );
};
