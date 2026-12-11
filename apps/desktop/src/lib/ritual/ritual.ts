import { groupModsByHero, type HeroSelectableMod } from "@/lib/mods/hero-mods";
import type { MatchHistoryEntry } from "@/lib/stats/api";
import { isUnscored, matchStatus } from "@/lib/stats/derive";
import { ModStatus } from "@/types/mods";

/** A short match says little about pace; souls a minute only count past this. */
const MIN_PUSH_SECONDS = 15 * 60;

interface HeroSouls {
  heroId: number;
  souls: number;
  matches: number;
  wins: number;
  /** Matches that counted for a result: the win-rate denominator. */
  scored: number;
}

export interface RitualMatches {
  /** Unix seconds of the first and last match counted. */
  from: number;
  to: number;
  matches: number;
  wins: number;
  /** Matches that counted for a result: the win-rate denominator. */
  scored: number;
  seconds: number;
  souls: number;
  /** Most souls first. */
  heroes: HeroSouls[];
  /** The match with the best souls a minute, among the long enough ones. */
  biggestPush: { match: MatchHistoryEntry; soulsPerMinute: number } | null;
}

/** Unix seconds, `to` excluded. */
export interface RitualSpan {
  from: number;
  to: number;
}

/** The year the recap tells: through January, the one that just ended. */
export const recapYear = (now: Date): number =>
  now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();

/** A calendar year in local time. */
export const yearSpan = (year: number): RitualSpan => ({
  from: new Date(year, 0, 1).getTime() / 1000,
  to: new Date(year + 1, 0, 1).getTime() / 1000,
});

const playedIn = (history: readonly MatchHistoryEntry[], span: RitualSpan) =>
  history.filter(
    (match) =>
      match.start_time >= span.from &&
      match.start_time < span.to &&
      matchStatus(match) !== "abandoned",
  );

/** The player's matches in `span`, or null without any. */
export const ritualMatches = (
  history: readonly MatchHistoryEntry[],
  span: RitualSpan,
): RitualMatches | null => {
  const matches = playedIn(history, span);
  if (matches.length === 0) return null;

  const byHero = new Map<number, HeroSouls>();
  let biggestPush: RitualMatches["biggestPush"] = null;
  for (const match of matches) {
    const won = matchStatus(match) === "win";
    const hero = byHero.get(match.hero_id) ?? {
      heroId: match.hero_id,
      souls: 0,
      matches: 0,
      wins: 0,
      scored: 0,
    };
    hero.souls += match.net_worth;
    hero.matches += 1;
    hero.wins += won ? 1 : 0;
    hero.scored += isUnscored(match) ? 0 : 1;
    byHero.set(match.hero_id, hero);

    if (match.match_duration_s >= MIN_PUSH_SECONDS) {
      const soulsPerMinute = match.net_worth / (match.match_duration_s / 60);
      if (biggestPush === null || soulsPerMinute > biggestPush.soulsPerMinute) {
        biggestPush = { match, soulsPerMinute };
      }
    }
  }

  const starts = matches.map((match) => match.start_time);
  return {
    from: Math.min(...starts),
    to: Math.max(...starts),
    matches: matches.length,
    wins: matches.filter((match) => matchStatus(match) === "win").length,
    scored: matches.filter((match) => !isUnscored(match)).length,
    seconds: matches.reduce((sum, match) => sum + match.match_duration_s, 0),
    souls: matches.reduce((sum, match) => sum + match.net_worth, 0),
    heroes: [...byHero.values()].sort((a, b) => b.souls - a.souls),
    biggestPush,
  };
};

export interface HeroLook<T> {
  hero: string;
  /** Skins in the library for this hero. */
  skins: number;
  /** The skin the hero wears now, when one is enabled. */
  worn: T | null;
}

export interface RitualArsenal<T> {
  /** Mods installed and enabled right now. */
  installed: number;
  /** Heroes with at least one skin, most skins first. */
  looks: HeroLook<T>[];
}

/** What the library holds now: DMM keeps no history of it. */
export const ritualArsenal = <T extends HeroSelectableMod>(
  localMods: T[],
): RitualArsenal<T> => {
  const groups = groupModsByHero(localMods, {
    includeExtras: false,
    hidden: new Set(),
  });
  const looks = [...groups]
    .filter(([, group]) => group.skins.length > 0)
    .map(([hero, group]) => ({
      hero,
      skins: group.skins.length,
      worn: group.activeSkins[0] ?? null,
    }))
    .sort((a, b) => b.skins - a.skins || a.hero.localeCompare(b.hero));
  return {
    installed: localMods.filter((mod) => mod.status === ModStatus.Installed)
      .length,
    looks,
  };
};

export interface RitualMoments {
  /** Longest run of wins in a row, in play order. */
  longestWinStreak: number;
  /** Matches started per weekday (0 is Monday) and hour, in local time. */
  week: number[][];
  /** The local day with the most matches. */
  busiestDay: { day: string; matches: number } | null;
  /** The match with the most kills, other than `otherThan`; null when none has a kill. */
  mostKills: MatchHistoryEntry | null;
  /** Ranked badge before the first and after the last ranked match. */
  rank: { first: number; last: number } | null;
  /** Whether each match was won, in play order. */
  results: boolean[];
}

const localDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** The moments of the period: streaks, when the player plays, standout matches. */
export const ritualMoments = (
  history: readonly MatchHistoryEntry[],
  span: RitualSpan,
  otherThan?: number,
): RitualMoments => {
  const matches = playedIn(history, span).sort(
    (a, b) => a.start_time - b.start_time,
  );

  let streak = 0;
  let longestWinStreak = 0;
  const week = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const days = new Map<string, number>();
  let mostKills: MatchHistoryEntry | null = null;
  for (const match of matches) {
    // A match that was not scored neither extends nor breaks a run, as in Stats.
    if (!isUnscored(match)) {
      streak = matchStatus(match) === "win" ? streak + 1 : 0;
      longestWinStreak = Math.max(longestWinStreak, streak);
    }
    const date = new Date(match.start_time * 1000);
    const weekday = (date.getDay() + 6) % 7;
    const row = week[weekday];
    if (row) row[date.getHours()] = (row[date.getHours()] ?? 0) + 1;
    const day = localDay(date);
    days.set(day, (days.get(day) ?? 0) + 1);
    if (
      match.match_id !== otherThan &&
      match.player_kills > (mostKills?.player_kills ?? 0)
    ) {
      mostKills = match;
    }
  }

  const busiest = [...days].reduce<[string, number] | null>(
    (best, entry) => (best === null || entry[1] > best[1] ? entry : best),
    null,
  );
  const badges = matches.flatMap((match) =>
    match.ranked_display_badge ? [match.ranked_display_badge] : [],
  );
  const [first] = badges;
  const last = badges.at(-1);

  return {
    longestWinStreak,
    week,
    busiestDay: busiest && { day: busiest[0], matches: busiest[1] },
    mostKills,
    rank: first !== undefined && last !== undefined ? { first, last } : null,
    results: matches.map((match) => matchStatus(match) === "win"),
  };
};
