import type { SquadInvite } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { classifySquadError } from "@/lib/squads/squads-api";
import { useInitialDisplayName } from "@/lib/squads/use-display-name";
import { useSquads } from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";
import { CreateSquadDialog } from "./create-squad-dialog";
import { InviteCodeDialog } from "./invite-code-dialog";
import { JoinSquadDialog } from "./join-squad-dialog";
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
  const displayName = usePersistedStore((state) => state.syncDisplayName);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [created, setCreated] = useState<CreatedInvite | null>(null);
  useInitialDisplayName(serverOrigin, steamId);

  const hasSquads = (squads.data?.length ?? 0) > 0;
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
        host={host}>
        <RecheckServerButton serverOrigin={serverOrigin} />
        {hasSquads && squadActions("sm")}
      </SquadsHeader>

      {squads.isPending && (
        <p className='text-muted-foreground text-sm'>
          {t("squads.list.loading")}
        </p>
      )}
      {squads.isError && (
        <SquadListError
          kind={classifySquadError(squads.error)}
          onRetry={() => void squads.refetch()}
        />
      )}
      {squads.data?.length === 0 && (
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
        onCreated={(squad, invite) =>
          setCreated({ squadName: squad.name, invite })
        }
        onOpenChange={setCreateOpen}
        open={createOpen}
        serverOrigin={serverOrigin}
      />
      <JoinSquadDialog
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
    </>
  );
};
