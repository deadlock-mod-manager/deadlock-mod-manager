import type { MatchmakingState } from "@/types/generated/MatchmakingState";

/** Why next-match skins are paused: matchmaking, or a console log that cannot tell. */
export type MatchmakingPause = "matchmaking" | "noConsoleLog";

/** Anything but a log that says "not in matchmaking" pauses; null is a failed read. */
export const matchmakingPause = (
  guard: MatchmakingState | null,
): MatchmakingPause | null => {
  if (guard === "idle") return null;
  return guard === "active" ? "matchmaking" : "noConsoleLog";
};

/** What a change of pause asks for: remove on entering one, apply again on leaving it. */
export const pauseTransition = (
  was: MatchmakingPause | null,
  now: MatchmakingPause | null,
): "pause" | "resume" | null => {
  if (now) return now === was ? null : "pause";
  return was ? "resume" : null;
};
