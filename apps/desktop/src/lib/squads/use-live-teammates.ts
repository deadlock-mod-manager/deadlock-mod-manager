import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { liveMatchOptions } from "@/hooks/use-live-match";
import { teammatesOf } from "./teammates";

const NO_TEAMMATES: readonly string[] = [];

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
