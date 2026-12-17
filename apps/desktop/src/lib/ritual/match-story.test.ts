import { describe, expect, it } from "bun:test";
import type { MatchMetadataPlayer } from "@/lib/stats/api";
import { MAP_RADIUS, matchMarks, soulStretches } from "./match-story";

const player = (
  slot: number,
  fields: Partial<MatchMetadataPlayer> = {},
): MatchMetadataPlayer => ({
  account_id: slot,
  player_match_outcome: null,
  abandon_match_time_s: null,
  player_slot: slot,
  team: 0,
  hero_id: 1,
  kills: 0,
  deaths: 0,
  assists: 0,
  net_worth: 0,
  last_hits: 0,
  denies: 0,
  level: 0,
  items: [],
  stats: [],
  death_details: [],
  mvp_rank: null,
  assigned_lane: null,
  ...fields,
});

describe("matchMarks", () => {
  it("keeps only the player's own kills, in order, placed on the minimap", () => {
    const me = player(1, {
      death_details: [
        { game_time_s: 50, killer_player_slot: 7, death_pos: { x: 0, y: 0 } },
      ],
    });
    const teammate = player(2, {
      death_details: [
        { game_time_s: 400, killer_player_slot: 1, death_pos: { x: 0, y: 0 } },
      ],
    });
    const enemy = player(7, {
      team: 1,
      death_details: [
        {
          game_time_s: 300,
          killer_player_slot: 1,
          death_pos: { x: MAP_RADIUS, y: MAP_RADIUS },
        },
        { game_time_s: 100, killer_player_slot: 1, death_pos: null },
        { game_time_s: 200, killer_player_slot: 2, death_pos: { x: 0, y: 0 } },
      ],
    });
    const marks = matchMarks([me, teammate, enemy], me);
    expect(marks.kills).toEqual([{ timeS: 300, left: 1, top: 0 }]);
    expect(marks.deaths).toEqual([{ timeS: 50, left: 0.5, top: 0.5 }]);
  });
});

const stat = (time_stamp_s: number, net_worth: number) => ({
  time_stamp_s,
  net_worth,
  kills: 0,
  deaths: 0,
  assists: 0,
  player_damage: 0,
  player_damage_taken: 0,
  player_healing: 0,
  damage_mitigated: 0,
  boss_damage: 0,
  shots_hit: 0,
  shots_missed: 0,
});

describe("soulStretches", () => {
  it("turns running totals into souls per stretch", () => {
    const me = player(1, { stats: [stat(360, 5000), stat(180, 2000)] });
    expect(soulStretches(me)).toEqual([
      { fromS: 0, toS: 180, souls: 2000 },
      { fromS: 180, toS: 360, souls: 3000 },
    ]);
  });
});
