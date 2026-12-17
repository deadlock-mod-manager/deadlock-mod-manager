import { describe, expect, it } from "bun:test";
import { ModCategory } from "@/lib/constants";
import type { HeroSelectableMod } from "@/lib/mods/hero-mods";
import type { MatchHistoryEntry } from "@/lib/stats/api";
import { ModStatus } from "@/types/mods";
import {
  recapYear,
  ritualArsenal,
  ritualMatches,
  ritualMoments,
  yearSpan,
} from "./ritual";

const ALL = { from: 0, to: Number.POSITIVE_INFINITY };

let nextMatchId = 0;
const makeMatch = (
  overrides: Partial<MatchHistoryEntry> = {},
): MatchHistoryEntry => ({
  account_id: 1,
  match_id: ++nextMatchId,
  hero_id: 15,
  hero_level: 20,
  start_time: 1_800_000_000,
  game_mode: 1,
  match_mode: 1,
  player_team: 0,
  player_kills: 6,
  player_deaths: 3,
  player_assists: 9,
  denies: 4,
  net_worth: 30_000,
  last_hits: 120,
  match_duration_s: 1800,
  match_result: 0,
  team_abandoned: false,
  abandoned_time_s: 0,
  objectives_mask_team0: 0,
  objectives_mask_team1: 0,
  ranked_display_badge: null,
  ranked_delta: null,
  ranked_calibration_match: null,
  ...overrides,
});

let nextModId = 0;
const makeMod = (
  overrides: Partial<HeroSelectableMod> = {},
): HeroSelectableMod => ({
  remoteId: `mod-${++nextModId}`,
  name: "Some Cosmetic",
  hero: null,
  category: ModCategory.SKINS,
  status: ModStatus.Downloaded,
  detectedHero: null,
  heroOverride: undefined,
  ...overrides,
});

describe("ritualMatches", () => {
  it("is null without a match in the period", () => {
    expect(
      ritualMatches([makeMatch({ start_time: 10 })], { ...ALL, from: 100 }),
    ).toBeNull();
  });

  it("totals the period and ranks heroes by souls", () => {
    const ritual = ritualMatches(
      [
        makeMatch({ hero_id: 1, net_worth: 20_000, start_time: 200 }),
        makeMatch({ hero_id: 2, net_worth: 50_000, start_time: 300 }),
        makeMatch({ hero_id: 1, net_worth: 40_000, match_result: 1 }),
        makeMatch({ hero_id: 3, start_time: 50 }),
      ],
      { ...ALL, from: 100 },
    );
    expect(ritual).toMatchObject({
      matches: 3,
      wins: 2,
      souls: 110_000,
      seconds: 5400,
      from: 200,
      to: 1_800_000_000,
    });
    expect(ritual?.heroes).toEqual([
      { heroId: 1, souls: 60_000, matches: 2, wins: 1, scored: 2 },
      { heroId: 2, souls: 50_000, matches: 1, wins: 1, scored: 1 },
    ]);
  });

  it("leaves abandoned matches out", () => {
    const ritual = ritualMatches(
      [makeMatch(), makeMatch({ abandoned_time_s: 300 })],
      ALL,
    );
    expect(ritual?.matches).toBe(1);
  });

  it("keeps a match that was not scored out of win rates and streaks", () => {
    const history = [
      makeMatch({ start_time: 1 }),
      makeMatch({ start_time: 2, player_match_outcome: 5 }),
      makeMatch({ start_time: 3 }),
    ];
    expect(ritualMatches(history, ALL)).toMatchObject({
      matches: 3,
      wins: 2,
      scored: 2,
    });
    expect(ritualMoments(history, ALL).longestWinStreak).toBe(2);
  });

  it("finds the best souls a minute among matches of 15 minutes or more", () => {
    const short = makeMatch({ net_worth: 20_000, match_duration_s: 600 });
    const fast = makeMatch({ net_worth: 60_000, match_duration_s: 1200 });
    const slow = makeMatch({ net_worth: 60_000, match_duration_s: 2400 });
    const ritual = ritualMatches([short, fast, slow], ALL);
    expect(ritual?.biggestPush).toEqual({ match: fast, soulsPerMinute: 3000 });
  });
});

describe("recapYear", () => {
  it("tells the year that just ended through January", () => {
    expect(recapYear(new Date(2027, 0, 1))).toBe(2026);
    expect(recapYear(new Date(2027, 0, 31, 23))).toBe(2026);
    expect(recapYear(new Date(2027, 1, 1))).toBe(2027);
    expect(recapYear(new Date(2026, 11, 31, 23))).toBe(2026);
  });

  it("counts a year from local 1 January up to the next", () => {
    const span = yearSpan(2026);
    expect(span).toEqual({
      from: new Date(2026, 0, 1).getTime() / 1000,
      to: new Date(2027, 0, 1).getTime() / 1000,
    });
    const matches = [
      makeMatch({ start_time: span.from - 1 }),
      makeMatch({ start_time: span.from }),
      makeMatch({ start_time: span.to - 1 }),
      makeMatch({ start_time: span.to }),
    ];
    expect(ritualMatches(matches, span)?.matches).toBe(2);
  });
});

describe("ritualArsenal", () => {
  it("counts installed mods and lists heroes by their number of skins", () => {
    const worn = makeMod({ detectedHero: "Haze", status: ModStatus.Installed });
    const arsenal = ritualArsenal([
      makeMod({ detectedHero: "Haze" }),
      worn,
      makeMod({ detectedHero: "Ivy" }),
      makeMod({ category: ModCategory.HUD, status: ModStatus.Installed }),
    ]);
    expect(arsenal.installed).toBe(2);
    expect(arsenal.looks).toEqual([
      { hero: "Haze", skins: 2, worn },
      { hero: "Ivy", skins: 1, worn: null },
    ]);
  });
});

const at = (iso: string) => new Date(iso).getTime() / 1000;

describe("ritualMoments", () => {
  it("finds the longest run of wins in play order", () => {
    const moments = ritualMoments(
      [
        makeMatch({ start_time: 5 }),
        makeMatch({ start_time: 1 }),
        makeMatch({ start_time: 2, match_result: 1 }),
        makeMatch({ start_time: 3 }),
        makeMatch({ start_time: 4 }),
      ],
      ALL,
    );
    expect(moments.longestWinStreak).toBe(3);
  });

  it("places matches on the local week and finds the busiest day", () => {
    const moments = ritualMoments(
      [
        makeMatch({ start_time: at("2026-12-07T22:10:00") }),
        makeMatch({ start_time: at("2026-12-07T23:00:00") }),
        makeMatch({ start_time: at("2026-12-09T22:30:00") }),
      ],
      ALL,
    );
    expect(moments.week[0]?.[22]).toBe(1);
    expect(moments.week[0]?.[23]).toBe(1);
    expect(moments.week[2]?.[22]).toBe(1);
    expect(moments.busiestDay).toEqual({ day: "2026-12-07", matches: 2 });
  });

  it("keeps the match with the most kills and the first and last rank", () => {
    const bloody = makeMatch({ player_kills: 21, start_time: 2 });
    const moments = ritualMoments(
      [
        makeMatch({ start_time: 1, ranked_display_badge: 72 }),
        bloody,
        makeMatch({ start_time: 3, ranked_display_badge: 75 }),
      ],
      ALL,
    );
    expect(moments.mostKills).toBe(bloody);
    expect(moments.rank).toEqual({ first: 72, last: 75 });
  });

  it("passes over the match shown already and matches without a kill", () => {
    const shown = makeMatch({ player_kills: 21 });
    const next = makeMatch({ player_kills: 12 });
    expect(ritualMoments([shown, next], ALL, shown.match_id).mostKills).toBe(
      next,
    );
    expect(
      ritualMoments([makeMatch({ player_kills: 0 })], ALL).mostKills,
    ).toBeNull();
  });

  it("has no rank without a ranked match", () => {
    expect(ritualMoments([makeMatch()], ALL).rank).toBeNull();
  });
});
