import type { Squad } from "@deadlock-mods/shared";
import { InviteCodeDialog } from "./invite-code-dialog";
import { InviteSteamFriendsDialog } from "./invite-steam-friends-dialog";
import type { SquadInviteStep } from "./squad-invite-step";

type SquadInviteFlowProps = {
  squad: Squad;
  /** The squad sends in-app invitations to Steam friends. */
  canInviteFriends: boolean;
  step: SquadInviteStep;
  onStepChange: (step: SquadInviteStep) => void;
};

/** The invite code dialog and, behind it, the Steam friends dialog of one squad. */
export const SquadInviteFlow = ({
  squad,
  canInviteFriends,
  step,
  onStepChange,
}: SquadInviteFlowProps) => (
  <>
    <InviteCodeDialog
      invite={step?.kind === "code" ? step.invite : null}
      onInviteSteamFriends={
        canInviteFriends ? () => onStepChange({ kind: "friends" }) : undefined
      }
      onOpenChange={(open) => {
        if (!open) onStepChange(null);
      }}
      squadName={squad.name}
    />
    {canInviteFriends && squad.invitations !== undefined && (
      <InviteSteamFriendsDialog
        invitations={squad.invitations}
        onOpenChange={(open) => onStepChange(open ? { kind: "friends" } : null)}
        open={step?.kind === "friends"}
        squad={squad}
      />
    )}
  </>
);
