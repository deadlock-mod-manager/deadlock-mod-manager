import type { SquadInvite } from "@deadlock-mods/shared";

/** Where a squad's invite flow stands: the new code, then optionally the Steam friends to invite. Null is closed. */
export type SquadInviteStep =
  | { kind: "code"; invite: SquadInvite }
  | { kind: "friends" }
  | null;
