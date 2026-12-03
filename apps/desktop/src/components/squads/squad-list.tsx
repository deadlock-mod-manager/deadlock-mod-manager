import type { Squad, SquadInvite } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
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
import { CreateSquadDialog } from "./create-squad-dialog";
import { FirstUseDialog } from "./first-use-dialog";
import { IncomingInvitations } from "./incoming-invitations";
import { InviteCodeDialog } from "./invite-code-dialog";
import { JoinSquadDialog } from "./join-squad-dialog";
import { OffRosterSkinsNotice } from "./off-roster-skins-notice";
import { countOnlineFriends } from "./online-friends";
import { RecheckServerButton } from "./recheck-server-button";
import { SquadCard } from "./squad-card";
import { SquadListError } from "./squad-list-error";
import { type SquadsConnection, SquadsHeader } from "./squads-header";
import { SquadsSteps } from "./squads-steps";

type SquadListProps = {
  serverOrigin: string;
  host: string;
  connection: SquadsConnection;
  steamId: string;
};

type CreatedInvite = { squadName: string; invite: SquadInvite };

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
  const displayName = usePersistedStore((state) => state.syncDisplayName);
  const pending = usePendingJoin((state) => state.pending);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [created, setCreated] = useState<CreatedInvite | null>(null);
  const [enteredSquad, setEnteredSquad] = useState<Squad | null>(null);
  useInitialDisplayName(serverOrigin, steamId);

  // The server shares by default, so a squad joined after "don't share" is told otherwise.
  const entered = (squad: Squad) => {
    const state = usePersistedStore.getState();
    if (state.receptionDefault === null) {
      setEnteredSquad(squad);
      setSetupOpen(true);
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

  const hasSquads = (squads.data?.length ?? 0) > 0;
  // Friends replace squads on the DMM backend, so there is nothing to create or join.
  const dmm = isDmmSquadsOrigin(serverOrigin);
  const squadActions = (size: "sm" | "default") => (
    <>
      <Button onClick={() => setCreateOpen(true)} size={size}>
        {t("squads.list.create")}
      </Button>
      <Button onClick={() => setJoinOpen(true)} size={size} variant='outline'>
        {t("squads.list.join")}
      </Button>
    </>
  );

  return (
    <>
      <SquadsHeader
        connection={connection}
        displayName={displayName}
        host={host}
        onlineFriends={
          squads.data
            ? countOnlineFriends(squads.data, steamId, Date.now())
            : null
        }>
        <RecheckServerButton serverOrigin={serverOrigin} />
        {hasSquads && !dmm && squadActions("sm")}
      </SquadsHeader>

      {!dmm && (
        <IncomingInvitations
          onAccepted={entered}
          serverOrigin={serverOrigin}
          steamId={steamId}
        />
      )}
      {receptionDefault === null && hasSquads && (
        <div className='flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 p-3'>
          <p className='text-sm'>{t("squads.firstUse.reminder")}</p>
          <Button onClick={() => setSetupOpen(true)} size='sm'>
            {t("squads.firstUse.choose")}
          </Button>
        </div>
      )}
      {hasSquads && <OffRosterSkinsNotice />}
      {(squads.isPending || join.isPending) && (
        <p className='text-muted-foreground text-sm'>
          {t(join.isPending ? "squads.list.joining" : "squads.list.loading")}
        </p>
      )}
      {squads.isError && (
        <SquadListError
          kind={classifySquadError(squads.error)}
          onRetry={() => void squads.refetch()}
        />
      )}
      {squads.data?.length === 0 && !join.isPending && (
        <SquadsSteps current='squad'>
          <div className='flex flex-wrap gap-2'>{squadActions("default")}</div>
        </SquadsSteps>
      )}
      {hasSquads && (
        <div className='flex flex-col gap-4'>
          {squads.data?.map((squad) => (
            <SquadCard
              key={squad.id}
              serverOrigin={serverOrigin}
              squad={squad}
              steamId={steamId}
            />
          ))}
        </div>
      )}

      <CreateSquadDialog
        onCreated={(squad, invite) => {
          setCreated({ squadName: squad.name, invite });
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
        onOpenChange={(open) => {
          if (!open) setCreated(null);
        }}
        squadName={created?.squadName ?? ""}
      />
      <FirstUseDialog
        onOpenChange={setSetupOpen}
        open={setupOpen && created === null}
        serverOrigin={serverOrigin}
        squads={
          enteredSquad === null ||
          squads.data?.some((squad) => squad.id === enteredSquad.id)
            ? (squads.data ?? [])
            : [...(squads.data ?? []), enteredSquad]
        }
        steamId={steamId}
      />
    </>
  );
};
