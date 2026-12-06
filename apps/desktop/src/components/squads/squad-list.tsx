import type { Squad, SquadInvite } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { memberLabel } from "@/lib/squads/member-label";
import { setPendingJoin, usePendingJoin } from "@/lib/squads/pending-join";
import { classifySquadError } from "@/lib/squads/squads-api";
import { useInitialDisplayName } from "@/lib/squads/use-display-name";
import {
  useJoinSquad,
  useSetSquadSharing,
  useSquads,
} from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import type { SyncServerStatus } from "@/lib/sync/server-status";
import { CreateSquadDialog } from "./create-squad-dialog";
import { IncomingInvitations } from "./incoming-invitations";
import { InviteCodeDialog } from "./invite-code-dialog";
import { InviteSteamFriendsDialog } from "./invite-steam-friends-dialog";
import { JoinSquadDialog } from "./join-squad-dialog";
import { UsersThreeIcon } from "@phosphor-icons/react";
import { MemberRowList } from "./member-row-list";
import { countOnlineFriends } from "./online-friends";
import { SquadListError } from "./squad-list-error";
import { SquadTabs } from "./squad-tabs";
import { SquadsHeader } from "./squads-header";
import { SquadsOfferBanners } from "./squads-offer-banners";
import { SquadsEmpty } from "./squads-empty";
import { SquadsLoading } from "./squads-loading";
import { SquadsReadyCard } from "./squads-ready-card";
import { SquadsSetupCard } from "./squads-setup-card";
import { SquadsSetupHeader } from "./squads-setup-header";
import { SquadsStatusCard } from "./squads-status-card";
import { SquadsYouCard } from "./squads-you-card";

type SquadListProps = {
  serverOrigin: string;
  host: string;
  connection: SyncServerStatus;
  steamId: string;
};

type CreatedInvite = { squad: Squad; invite: SquadInvite };

export const SquadList = ({
  serverOrigin,
  host,
  connection,
  steamId,
}: SquadListProps) => {
  const { t } = useTranslation();
  const squads = useSquads(serverOrigin);
  const join = useJoinSquad(serverOrigin);
  const setSharing = useSetSquadSharing(serverOrigin);
  const receptionDefault = usePersistedStore((state) => state.receptionDefault);
  const pending = usePendingJoin((state) => state.pending);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [created, setCreated] = useState<CreatedInvite | null>(null);
  const [invitingFor, setInvitingFor] = useState<Squad | null>(null);
  const [enteredSquad, setEnteredSquad] = useState<Squad | null>(null);
  const [selectedSquadId, setSelectedSquadId] = useState<string | null>(null);
  const displayName = usePersistedStore((state) => state.syncDisplayName);
  useInitialDisplayName(serverOrigin, steamId);

  // The server shares by default, so a squad joined after "don't share" is told otherwise.
  const entered = (squad: Squad) => {
    setSelectedSquadId(squad.id);
    const state = usePersistedStore.getState();
    if (state.receptionDefault === null) {
      setEnteredSquad(squad);
    } else if (!state.shareSkins) {
      setSharing.mutate({ squadId: squad.id, sharesSkins: false });
    }
  };

  // Used once, read from the store so a repeated effect finds it gone: a
  // failed join is not retried, since the server limits failed attempts.
  useEffect(() => {
    const invite = usePendingJoin.getState().pending;
    if (!invite?.confirmed || invite.origin !== serverOrigin) return;
    setPendingJoin(null);
    join.mutate({ code: invite.code }, { onSuccess: entered });
  }, [pending, serverOrigin]);

  const list = squads.data ?? [];
  // The list catches up with a squad created a moment ago, invitations included.
  const latest = (squad: Squad) =>
    list.find((entry) => entry.id === squad.id) ?? squad;
  const invitationsOf = (squad: Squad) => latest(squad).invitations;
  const hasSquads = list.length > 0;
  const setupSquads =
    enteredSquad === null || list.some((squad) => squad.id === enteredSquad.id)
      ? list
      : [...list, enteredSquad];
  // Friends replace squads on the DMM backend, so there is nothing to create or join.
  const dmm = isDmmSquadsOrigin(serverOrigin);
  const [friendsSquad] = list;
  const settingUp = receptionDefault === null && setupSquads.length > 0;
  const self = setupSquads
    .flatMap((squad) => squad.members)
    .find((member) => member.steamId === steamId);
  const setupName =
    displayName ?? memberLabel(self ?? { steamId, displayName: null });

  return (
    <>
      {settingUp ? (
        <SquadsSetupHeader name={setupName} />
      ) : (
        <SquadsHeader
          connection={connection}
          host={host}
          onlineFriends={
            squads.data ? countOnlineFriends(list, steamId, Date.now()) : null
          }
          serverOrigin={serverOrigin}
          steamId={steamId}
        />
      )}

      {!dmm && (
        <IncomingInvitations
          onAccepted={entered}
          serverOrigin={serverOrigin}
          steamId={steamId}
        />
      )}
      {settingUp && (
        <SquadsSetupCard
          onDone={() => setEnteredSquad(null)}
          serverOrigin={serverOrigin}
          squads={setupSquads}
          steamId={steamId}
        />
      )}
      {squads.isPending && <SquadsLoading />}
      {join.isPending && (
        <p className='text-muted-foreground text-sm'>
          {t("squads.list.joining")}
        </p>
      )}
      {squads.isError && (
        <SquadListError
          cachedAt={squads.data ? squads.dataUpdatedAt : undefined}
          kind={classifySquadError(squads.error)}
          onRetry={() => void squads.refetch()}
          serverOrigin={serverOrigin}
          steamId={steamId}
        />
      )}
      {!dmm && squads.data?.length === 0 && !join.isPending && (
        <SquadsStatusCard
          actions={
            <>
              <Button onClick={() => setCreateOpen(true)}>
                {t("squads.list.create")}
              </Button>
              <Button onClick={() => setJoinOpen(true)} variant='outline'>
                {t("squads.list.join")}
              </Button>
            </>
          }
          body={t("squads.redesign.b.list.noSquadsBody")}
          icon={<UsersThreeIcon />}
          title={t("squads.redesign.b.list.noSquads")}
        />
      )}
      {dmm && friendsSquad && (
        <div className='grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]'>
          <div className='flex min-w-0 flex-col gap-3.5'>
            <SquadsOfferBanners squads={list} steamId={steamId} />
            {friendsSquad.members.some(
              (member) => member.steamId !== steamId,
            ) ? (
              <MemberRowList
                serverOrigin={serverOrigin}
                squad={friendsSquad}
                steamId={steamId}
              />
            ) : (
              <SquadsEmpty />
            )}
          </div>
          <aside className='flex min-w-0 flex-col gap-3.5'>
            <SquadsYouCard
              squad={friendsSquad}
              squads={list}
              steamId={steamId}
            />
            <SquadsReadyCard squads={list} steamId={steamId} />
          </aside>
        </div>
      )}
      {!dmm && hasSquads && (
        <div className='flex flex-col gap-4'>
          <SquadsOfferBanners squads={list} steamId={steamId} />
          <SquadTabs
            onCreateSquad={() => setCreateOpen(true)}
            onJoinSquad={() => setJoinOpen(true)}
            onSelectedChange={setSelectedSquadId}
            renderAside={(squad) => (
              <SquadsYouCard
                compact
                squad={squad}
                squads={list}
                steamId={steamId}
              />
            )}
            selectedId={selectedSquadId}
            serverOrigin={serverOrigin}
            squads={list}
            steamId={steamId}
          />
        </div>
      )}

      <CreateSquadDialog
        onCreated={(squad, invite) => {
          setCreated({ squad, invite });
          entered(squad);
        }}
        onOpenChange={setCreateOpen}
        open={createOpen}
        serverOrigin={serverOrigin}
      />
      <JoinSquadDialog
        onJoined={entered}
        onOpenChange={setJoinOpen}
        open={joinOpen}
        serverOrigin={serverOrigin}
      />
      <InviteCodeDialog
        invite={created?.invite ?? null}
        onInviteSteamFriends={
          created && invitationsOf(created.squad) !== undefined
            ? () => {
                setInvitingFor(created.squad);
                setCreated(null);
              }
            : undefined
        }
        onOpenChange={(open) => {
          if (!open) setCreated(null);
        }}
        squadName={created?.squad.name ?? ""}
      />
      {invitingFor && (
        <InviteSteamFriendsDialog
          invitations={invitationsOf(invitingFor) ?? []}
          onOpenChange={(open) => {
            if (!open) setInvitingFor(null);
          }}
          open
          serverOrigin={serverOrigin}
          squad={latest(invitingFor)}
          steamId={steamId}
        />
      )}
    </>
  );
};
