import { describe, expect, it } from "bun:test";
import type { LiveScoreboard } from "@/types/generated/LiveScoreboard";
import type { LiveScoreboardPlayer } from "@/types/generated/LiveScoreboardPlayer";
import { teammatesOf } from "./teammates";

const player = (
  accountId: number | null,
  isLocal = false,
): LiveScoreboardPlayer => ({
  name: `player-${accountId}`,
  accountId,
  heroId: null,
  heroName: null,
  souls: null,
  level: null,
  kills: null,
  deaths: null,
  assists: null,
  objectiveDamage: null,
  isLocal,
  isDead: false,
});

const board = (
  friendly: LiveScoreboardPlayer[],
  enemy: LiveScoreboardPlayer[] = [],
): LiveScoreboard => ({
  clockSeconds: null,
  friendly,
  enemy,
  team: "hiddenKing",
  reportedAt: null,
});

describe("teammatesOf", () => {
  it("turns the other players on the user's team into SteamID64s", () => {
    expect(
      teammatesOf({
        scoreboard: board(
          [player(1, true), player(316_478_592), player(null)],
          [player(42)],
        ),
        lastMatch: null,
      }),
    ).toEqual(["76561198276744320"]);
  });

  it("falls back to the last match once its lobby closed", () => {
    expect(
      teammatesOf({
        scoreboard: null,
        lastMatch: { matchId: "1", scoreboard: board([player(5)]) },
      }),
    ).toEqual(["76561197960265733"]);
  });

  it("is empty without a board", () => {
    expect(teammatesOf(undefined)).toEqual([]);
  });
});
