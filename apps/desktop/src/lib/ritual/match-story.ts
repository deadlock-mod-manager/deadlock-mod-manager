import type { MatchMetadataPlayer } from "@/lib/stats/api";

// shortcut: the map's size and art are fixed here; read them from /v1/assets/map if Valve reshapes the map.
export const MAP_RADIUS = 10752;
export const MINIMAP_URL =
  "https://assets-bucket.deadlock-api.com/assets-api-res/images/maps/minimap_midtown_mid.png";

interface MapMark {
  timeS: number;
  /** 0 to 1 across the minimap image, from its left edge. */
  left: number;
  /** 0 to 1 down the minimap image, from its top edge. */
  top: number;
}

const onMap = (
  timeS: number,
  position: { x: number; y: number } | null | undefined,
): MapMark | null =>
  position
    ? {
        timeS,
        left: 0.5 + position.x / (2 * MAP_RADIUS),
        top: 0.5 - position.y / (2 * MAP_RADIUS),
      }
    : null;

const byTime = (a: MapMark, b: MapMark) => a.timeS - b.timeS;

/** Where the player took each kill and fell each time, in the order they happened. */
export const matchMarks = (
  players: MatchMetadataPlayer[],
  me: MatchMetadataPlayer,
) => ({
  kills: players
    .filter((player) => player.team !== me.team)
    .flatMap((player) => player.death_details)
    .filter((death) => death.killer_player_slot === me.player_slot)
    .map((death) => onMap(death.game_time_s, death.death_pos))
    .filter((mark) => mark !== null)
    .sort(byTime),
  deaths: me.death_details
    .map((death) => onMap(death.game_time_s, death.death_pos))
    .filter((mark) => mark !== null)
    .sort(byTime),
});

interface SoulStretch {
  fromS: number;
  toS: number;
  souls: number;
}

/** The souls gathered in each stretch between two of the match's snapshots. */
export const soulStretches = (me: MatchMetadataPlayer): SoulStretch[] => {
  const snapshots = [...me.stats].sort(
    (a, b) => a.time_stamp_s - b.time_stamp_s,
  );
  return snapshots.map((snapshot, at) => {
    const before = snapshots[at - 1];
    return {
      fromS: before?.time_stamp_s ?? 0,
      toS: snapshot.time_stamp_s,
      souls: Math.max(0, snapshot.net_worth - (before?.net_worth ?? 0)),
    };
  });
};
