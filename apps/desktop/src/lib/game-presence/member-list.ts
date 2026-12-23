import type {
  DiscordActivity,
  MemberListText,
} from "@deadlock-mods/deadlock-discord-presence";

/** What follows Discord's own "Playing" under the player's name. */
export const memberListLine = (
  activity: DiscordActivity,
  source: MemberListText,
): string => {
  const line = source === "name" ? null : activity[source];
  return line?.replace(/^Playing /, "") ?? "Deadlock";
};
