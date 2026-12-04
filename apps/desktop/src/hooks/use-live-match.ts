import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useState } from "react";
import { useGameRunning } from "@/hooks/use-mod-health";
import {
  type SoulsPoint,
  soulsTrailOf,
  useLiveSession,
} from "@/lib/stats/live-session";
import { type LiveBoard, liveBoard } from "@/lib/stats/live-view";
import { teammatesOf } from "@/lib/squads/teammates";
import type { LiveMatchStatus } from "@/types/generated/LiveMatchStatus";

/**
 * Matches the game logged that the API's history does not contain. A non-empty
 * result means the page is showing an incomplete picture of today.
 */
export const useMissingLocalMatches = (
  apiMatchIds: number[],
  enabled: boolean,
) => {
  const detection = useLiveMatchDetection(enabled);

  return useMemo(() => {
    const known = new Set(apiMatchIds.map(String));
    return (detection.data?.recentMatchIds ?? []).filter(
      (id) => !known.has(id),
    );
  }, [detection.data, apiMatchIds]);
};

/**
 * Polling is nicer than keeping a watcher alive, and it is cheap enough to do
 * often: the backend caches the game path and reads only the bytes the log has
 * grown by, so a poll is a stat plus a few kilobytes. Queue and lobby lines land
 * within this of being written.
 */
const DETECT_INTERVAL_MS = 5_000;
/** Queues resolve in well under a minute, so watch them more closely. */
const QUEUED_INTERVAL_MS = 2_000;
/** The bridge reports every couple of seconds while numbers change. */
const IN_MATCH_INTERVAL_MS = 2_000;
const NO_TEAMMATES: readonly string[] = [];

const liveMatchOptions = (enabled: boolean) => ({
  queryKey: ["live-match"],
  queryFn: () => invoke<LiveMatchStatus>("get_live_match"),
  refetchInterval: (query: {
    state: { data: LiveMatchStatus | undefined };
  }) => {
    if (!enabled) return false;
    // A board without a lobby is a bot or practice match, which logs none.
    if (query.state.data?.current || query.state.data?.scoreboard) {
      return IN_MATCH_INTERVAL_MS;
    }
    return query.state.data?.queuedSince
      ? QUEUED_INTERVAL_MS
      : DETECT_INTERVAL_MS;
  },
  enabled,
  meta: { skipGlobalErrorHandler: true },
});

export const useLiveMatchDetection = (enabled: boolean) =>
  useQuery(liveMatchOptions(enabled));

/**
 * The user's teammates from the live board. The last team is kept while `enabled`, so it
 * still counts in the queue before the next match. Only re-renders when the team changes,
 * and keeps polling while the app is minimized, as it usually is in a match.
 */
export const useLiveTeammates = (enabled: boolean): readonly string[] => {
  const seen =
    useQuery({
      ...liveMatchOptions(enabled),
      select: teammatesOf,
      refetchIntervalInBackground: true,
    }).data ?? NO_TEAMMATES;
  const [kept, setKept] = useState(NO_TEAMMATES);
  const team = !enabled ? NO_TEAMMATES : seen.length > 0 ? seen : kept;
  if (team !== kept) setKept(team);
  return team;
};

/**
 * The board the bridge reports, for the parts of the Stats page outside the Live
 * tab. Shares the tab's query, so no extra polls.
 */
export const useLiveBoard = (): LiveBoard => {
  const detection = useLiveMatchDetection(true);
  const gameRunning = useGameRunning();
  return liveBoard(detection.data, gameRunning, Date.now());
};

/**
 * The local player's souls at every report this match. The session store keeps
 * it while the Live tab is closed.
 */
export const useSoulsTrail = (
  matchId: string | null,
  minutes: number | null,
  souls: number | null,
): SoulsPoint[] => {
  const recordSouls = useLiveSession((state) => state.recordSouls);
  const trail = useLiveSession((state) => soulsTrailOf(state.trails, matchId));

  useEffect(() => {
    if (minutes === null || souls === null) return;
    recordSouls(matchId, { minutes, souls });
  }, [recordSouls, matchId, minutes, souls]);

  return trail;
};
