import type { Squad } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { UsersThreeIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { setPendingJoin, usePendingJoin } from "@/lib/squads/pending-join";
import { useJoinSquad } from "@/lib/squads/use-squads";
import { CreateSquadDialog } from "./create-squad-dialog";
import { JoinSquadDialog } from "./join-squad-dialog";
import { SquadInviteFlow } from "./squad-invite-flow";
import type { SquadInviteStep } from "./squad-invite-step";
import { SquadTabs } from "./squad-tabs";
import { SquadsOfferBanners } from "./squads-offer-banners";
import { useSquadsSession } from "./squads-session-context";
import { SquadsStatusCard } from "./squads-status-card";
import { SquadsYouCardCompact } from "./squads-you-card-compact";

type OwnServerSquadsViewProps = {
  /** Undefined until the list has loaded once. */
  squads: readonly Squad[] | undefined;
  selectedSquadId: string | null;
  onSelectedChange: (squadId: string) => void;
  onEntered: (squad: Squad) => void;
};

type Inviting = { squad: Squad; step: SquadInviteStep };

/** Squads on a server of the user's own: tabs per squad, and ways to create or join one. */
export const OwnServerSquadsView = ({
  squads,
  selectedSquadId,
  onSelectedChange,
  onEntered,
}: OwnServerSquadsViewProps) => {
  const { t } = useTranslation();
  const { serverOrigin } = useSquadsSession();
  const join = useJoinSquad(serverOrigin);
  const pending = usePendingJoin((state) => state.pending);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [inviting, setInviting] = useState<Inviting | null>(null);

  // Used once, read from the store so a repeated effect finds it gone: a
  // failed join is not retried, since the server limits failed attempts.
  useEffect(() => {
    const invite = usePendingJoin.getState().pending;
    if (!invite?.confirmed || invite.origin !== serverOrigin) return;
    setPendingJoin(null);
    join.mutate({ code: invite.code }, { onSuccess: onEntered });
  }, [pending, serverOrigin]);

  const list = squads ?? [];
  // The list catches up with a squad created a moment ago, invitations included.
  const invitingSquad = inviting
    ? (list.find((entry) => entry.id === inviting.squad.id) ?? inviting.squad)
    : null;

  return (
    <>
      {join.isPending && (
        <p className='text-muted-foreground text-sm'>
          {t("squads.list.joining")}
        </p>
      )}
      {squads?.length === 0 && !join.isPending && (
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
          body={t("squads.home.list.noSquadsBody")}
          icon={<UsersThreeIcon />}
          title={t("squads.home.list.noSquads")}
        />
      )}
      {list.length > 0 && (
        <div className='flex flex-col gap-4'>
          <SquadsOfferBanners />
          <SquadTabs
            onCreateSquad={() => setCreateOpen(true)}
            onJoinSquad={() => setJoinOpen(true)}
            onSelectedChange={onSelectedChange}
            renderAside={(squad) => <SquadsYouCardCompact squad={squad} />}
            selectedId={selectedSquadId}
            squads={list}
          />
        </div>
      )}

      <CreateSquadDialog
        onCreated={(squad, invite) => {
          setInviting({ squad, step: { kind: "code", invite } });
          onEntered(squad);
        }}
        onOpenChange={setCreateOpen}
        open={createOpen}
      />
      <JoinSquadDialog
        onJoined={onEntered}
        onOpenChange={setJoinOpen}
        open={joinOpen}
      />
      {inviting && invitingSquad && (
        <SquadInviteFlow
          canInviteFriends={invitingSquad.invitations !== undefined}
          onStepChange={(step) => setInviting(step && { ...inviting, step })}
          squad={invitingSquad}
          step={inviting.step}
        />
      )}
    </>
  );
};
