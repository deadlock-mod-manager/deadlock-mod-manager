import { describe, expect, it } from "bun:test";
import type { SteamAccount } from "@/hooks/use-steam-accounts";
import {
  heroMatchCounts,
  suggestionAccountId,
  topHeroesByMatches,
} from "./main-heroes";

describe("heroMatchCounts", () => {
  const names = new Map([
    [1, "Haze"],
    [2, "Mo & Krill"],
    [3, "haze"],
  ]);

  it("maps hero ids to picker keys, merging aliases and dropping unknown ids", () => {
    expect(
      heroMatchCounts(
        [
          { hero_id: 1, matches_played: 4 },
          { hero_id: 2, matches_played: 7 },
          { hero_id: 3, matches_played: 1 },
          { hero_id: 99, matches_played: 50 },
        ],
        (id) => names.get(id),
      ),
    ).toEqual([
      { hero: "Haze", matches: 5 },
      { hero: "Mo & Krill", matches: 7 },
    ]);
  });
});

describe("topHeroesByMatches", () => {
  it.each([
    [[], []],
    [[{ hero: "Haze", matches: 2 }], []],
    [
      [
        { hero: "Wraith", matches: 10 },
        { hero: "Haze", matches: 10 },
        { hero: "Abrams", matches: 30 },
        { hero: "Dynamo", matches: 3 },
        { hero: "Bebop", matches: 2 },
      ],
      ["Abrams", "Haze", "Wraith"],
    ],
  ])("ranks %p as %p", (stats, expected) => {
    expect(topHeroesByMatches(stats)).toEqual(expected);
  });

  it("honours the limit and minimum", () => {
    const stats = [
      { hero: "Haze", matches: 5 },
      { hero: "Wraith", matches: 1 },
    ];
    expect(topHeroesByMatches(stats, 1, 1)).toEqual(["Haze"]);
    expect(topHeroesByMatches(stats, 3, 1)).toEqual(["Haze", "Wraith"]);
  });
});

const account = (
  accountId: number,
  isActive: boolean,
  lastSeen: number | null,
): SteamAccount => ({
  accountId,
  steamId64: String(76_561_197_960_265_728n + BigInt(accountId)),
  accountName: `account${accountId}`,
  personaName: null,
  isActive,
  hasDeadlock: true,
  lastSeen,
});

describe("suggestionAccountId", () => {
  it("uses the signed-in Steam ID, then the active account, then the latest one", () => {
    expect(suggestionAccountId("76561197960265738", [])).toBe(10);
    expect(
      suggestionAccountId(null, [account(1, false, 9), account(2, true, 1)]),
    ).toBe(2);
    expect(
      suggestionAccountId(null, [account(1, false, 1), account(2, false, 9)]),
    ).toBe(2);
    expect(suggestionAccountId(null, [])).toBeNull();
  });
});
