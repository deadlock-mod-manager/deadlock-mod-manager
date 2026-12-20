export type MemberSkinsView =
  | "loadout"
  | "ownSharingOff"
  | "noLoadout"
  | "notSharing";

type MemberSkinsViewInput = {
  isSelf: boolean;
  /** The user's own global switch; with it off nothing is published, whatever the server holds. */
  shareSkins: boolean;
  sharesSkins: boolean;
  hasLoadout: boolean;
};

export const memberSkinsView = ({
  isSelf,
  shareSkins,
  sharesSkins,
  hasLoadout,
}: MemberSkinsViewInput): MemberSkinsView => {
  if (isSelf && !shareSkins) return "ownSharingOff";
  if (!sharesSkins) return "notSharing";
  return hasLoadout ? "loadout" : "noLoadout";
};
