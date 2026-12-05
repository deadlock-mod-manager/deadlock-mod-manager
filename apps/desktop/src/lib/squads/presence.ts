const ONLINE_WINDOW_MS = 3 * 60_000;

export type Presence = "online" | "offline" | "unknown";
export type MemberStatus = Presence | "playing";

/** `undefined` comes from servers that do not report presence; `null` means never seen. */
export const memberPresence = (
  lastSeenAt: string | null | undefined,
  now: number,
): Presence => {
  if (lastSeenAt === undefined) return "unknown";
  if (lastSeenAt === null) return "offline";
  return now - Date.parse(lastSeenAt) <= ONLINE_WINDOW_MS
    ? "online"
    : "offline";
};

/** `inGame` is absent from older servers and null when the member does not share it; both read as online. */
export const memberStatus = (
  lastSeenAt: string | null | undefined,
  inGame: boolean | null | undefined,
  now: number,
): MemberStatus => {
  const presence = memberPresence(lastSeenAt, now);
  return presence === "online" && inGame === true ? "playing" : presence;
};

/** The dot before a member's name; a playing member's controller is in their activity badge. */
export const presenceDot = (
  status: MemberStatus,
): Exclude<Presence, "unknown"> | null => {
  if (status === "unknown") return null;
  return status === "playing" ? "online" : status;
};
