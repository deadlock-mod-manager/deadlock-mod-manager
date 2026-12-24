import type { SendFriendRequestV3Input } from "@deadlock-mods/shared";

/** Who the add form sends to; a custom Steam link resolves to a SteamID64 first. */
export type FriendTarget =
  | SendFriendRequestV3Input
  | { kind: "steamVanity"; vanity: string };

export type AddFriendFeedback =
  | "invalid"
  | "vanitySignIn"
  | "unknownVanity"
  | "lookupFailed"
  | "self"
  | "limitReached"
  | "accountRequired"
  | "sent"
  | "accepted"
  | "alreadyFriends";
