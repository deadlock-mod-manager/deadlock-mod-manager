import type { Squad } from "@deadlock-mods/shared";
import { useState } from "react";
import { memberLabel } from "@/lib/squads/member-label";
import { classifySquadError } from "@/lib/squads/squads-api";
import { useInitialDisplayName } from "@/lib/squads/use-display-name";
import { useSetSquadSharing, useSquads } from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import type { SyncServerStatus } from "@/lib/sync/server-status";
import { DmmFriendsView } from "./dmm-friends-view";
import { IncomingInvitations } from "./incoming-invitations";
import { countOnlineFriends } from "./online-friends";
import { OwnServerSquadsView } from "./own-server-squads-view";
import { SquadListError } from "./squad-list-error";
import { SquadsHeader } from "./squads-header";
import { SquadsLoading } from "./squads-loading";
import { useSquadsSession } from "./squads-session-context";
import { SquadsSetupCard } from "./squads-setup-card";
import { SquadsSetupHeader } from "./squads-setup-header";

type SquadListProps = {
  host: string;
  connection: SyncServerStatus;
};

/** The signed-in Squads page: its header, first-time setup, and the view for the server's kind. */
export const SquadList = ({ host, connection }: SquadListProps) => {
  const { serverOrigin, steamId } = useSquadsSession();
  const squads = useSquads(serverOrigin);
  const setSharing = useSetSquadSharing(serverOrigin);
  const receptionDefault = usePersistedStore((state) => state.receptionDefault);
  const displayName = usePersistedStore((state) => state.syncDisplayName);
  const [enteredSquad, setEnteredSquad] = useState<Squad | null>(null);
  const [selectedSquadId, setSelectedSquadId] = useState<string | null>(null);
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

  const list = squads.data ?? [];
  // Friends replace squads on the DMM backend, so there is nothing to create or join.
  const dmm = isDmmSquadsOrigin(serverOrigin);
  const [friendsSquad] = list;
  const setupSquads =
    enteredSquad === null || list.some((squad) => squad.id === enteredSquad.id)
      ? list
      : [...list, enteredSquad];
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
        />
      )}

      {!dmm && <IncomingInvitations onAccepted={entered} />}
      {settingUp && (
        <SquadsSetupCard
          onDone={() => setEnteredSquad(null)}
          squads={setupSquads}
        />
      )}
      {squads.isPending && <SquadsLoading />}
      {squads.isError && (
        <SquadListError
          cachedAt={squads.data ? squads.dataUpdatedAt : undefined}
          isRefetching={squads.isRefetching}
          kind={classifySquadError(squads.error)}
          onRetry={() => void squads.refetch()}
        />
      )}
      {dmm ? (
        !settingUp &&
        friendsSquad && <DmmFriendsView friendsSquad={friendsSquad} />
      ) : (
        <OwnServerSquadsView
          onEntered={entered}
          onSelectedChange={setSelectedSquadId}
          selectedSquadId={selectedSquadId}
          squads={squads.data}
        />
      )}
    </>
  );
};
