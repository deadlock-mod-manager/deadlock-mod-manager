import { Button } from "@deadlock-mods/ui/components/button";
import { Loader2 } from "@deadlock-mods/ui/icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { RitualStoryPlayer } from "@/components/ritual/ritual-story";
import {
  useHeroCatalog,
  usePlayerStats,
  useRankAssets,
} from "@/hooks/use-player-stats";
import { useSelectedSteamAccount } from "@/hooks/use-steam-accounts";
import { filterHiddenNSFWItems } from "@/lib/mods/nsfw-visibility";
import {
  recapYear,
  ritualArsenal,
  ritualMatches,
  ritualMoments,
  yearSpan,
} from "@/lib/ritual/ritual";
import type { RitualStory } from "@/lib/ritual/story";
import type { MatchHistoryEntry, RankAsset } from "@/lib/stats/api";
import { formatDayTick } from "@/lib/stats/format";
import { usePersistedStore } from "@/lib/store";

const NO_RANKS: RankAsset[] = [];
// Today's matches come from the game, which may never answer: the story opens without them after this.
const LOCAL_MATCHES_WAIT_MS = 3000;
// Cached history opens the story anyway if its refresh has not answered by then.
const HISTORY_REFRESH_WAIT_MS = 8000;

const useWaited = (ms: number) => {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), ms);
    return () => window.clearTimeout(timer);
  }, [ms]);
  return waited;
};

/** The player's year as a story, pushed down one lane objective by objective. */
const Ritual = () => {
  const { t, i18n } = useTranslation();
  const { accountId, isPending: accountsPending } = useSelectedSteamAccount();
  const stats = usePlayerStats(accountId);
  const { heroesById, isPending: heroesPending } = useHeroCatalog();
  const localMods = usePersistedStore((state) => state.localMods);
  const hideNSFW = usePersistedStore((state) => state.nsfwSettings.hideNSFW);
  const hiddenHeroMods = usePersistedStore((state) => state.hiddenHeroMods);
  const ranks = useRankAssets();
  const localWaited = useWaited(LOCAL_MATCHES_WAIT_MS);
  const refreshWaited = useWaited(HISTORY_REFRESH_WAIT_MS);
  const rankAssets = ranks.data?.data ?? NO_RANKS;
  const year = recapYear(new Date());
  // Shown once everything it tells has landed, so the story doesn't start over with late data.
  const waiting =
    accountsPending ||
    stats.matchesPending ||
    (stats.localMatchesLoading && !localWaited) ||
    heroesPending ||
    ranks.isLoading;
  // Matches that land after the story opens would reshape the pages under the player.
  const frozen = useRef<{
    accountId: number | null;
    matches: MatchHistoryEntry[];
  } | null>(null);
  if (frozen.current !== null && frozen.current.accountId !== accountId) {
    frozen.current = null;
  }
  // Cached history can be out of date, so the story waits a while for its refresh too.
  const loading =
    waiting ||
    (frozen.current === null && stats.matchesFetching && !refreshWaited);
  if (!loading && !stats.isError && frozen.current === null) {
    frozen.current = { accountId, matches: stats.allMatches };
  }
  const matches = frozen.current?.matches ?? stats.allMatches;
  const ritual = useMemo(
    () => ritualMatches(matches, yearSpan(year)),
    [matches, year],
  );
  const moments = useMemo(
    () =>
      ritualMoments(
        matches,
        yearSpan(year),
        ritual?.biggestPush?.match.match_id,
      ),
    [matches, year, ritual],
  );
  // Hidden and, when asked, NSFW skins stay out of the recap, as in the Wardrobe.
  const arsenal = useMemo(
    () =>
      ritualArsenal(
        (filterHiddenNSFWItems(localMods, hideNSFW) ?? []).filter(
          (mod) => !hiddenHeroMods[mod.remoteId],
        ),
      ),
    [localMods, hideNSFW, hiddenHeroMods],
  );
  const story = useMemo((): RitualStory | null => {
    if (ritual === null) return null;
    return {
      ritual,
      moments,
      arsenal,
      period: t("ritual.period", {
        from: formatDayTick(ritual.from, i18n.language),
        to: formatDayTick(ritual.to, i18n.language),
        year,
      }),
      heroesById,
      rankAssets,
      accountId,
    };
  }, [
    ritual,
    moments,
    arsenal,
    heroesById,
    rankAssets,
    accountId,
    year,
    t,
    i18n.language,
  ]);

  if (loading) {
    return (
      <div className='flex flex-1 items-center justify-center gap-2 text-muted-foreground'>
        <Loader2 className='h-4 w-4 animate-spin' />
        {t("ritual.loading")}
      </div>
    );
  }
  // Today's local matches alone would pass for the whole year.
  if (
    accountId !== null &&
    stats.isError &&
    (story === null || stats.matchesMissing)
  ) {
    return (
      <div className='flex flex-1 flex-col items-center justify-center gap-3 text-muted-foreground'>
        {t("ritual.error")}
        <Button
          onClick={() => stats.refetchMatches()}
          size='sm'
          variant='outline'>
          {t("ritual.retry")}
        </Button>
      </div>
    );
  }
  if (story === null) {
    return (
      <div className='flex flex-1 items-center justify-center text-muted-foreground'>
        {t(accountId === null ? "ritual.noAccount" : "ritual.empty", { year })}
      </div>
    );
  }

  return (
    <div className='flex w-full flex-1 items-center justify-center overflow-y-auto py-8'>
      <RitualStoryPlayer story={story} />
    </div>
  );
};

export default Ritual;
