import type { BadgeRange, HeroCombStats } from "@/lib/stats/api";

/** Deadlock queues parties of up to six, a full team. */
export const MAX_PARTY_SIZE = 6;

/** Each player offers up to three heroes in queue; the game gives them one. */
export const MAX_PICKS = 3;

/**
 * Below this many matches a lineup's winrate is mostly noise, so the list mutes
 * it instead of hiding it: a rare lineup is still one the party can get.
 */
export const LOW_SAMPLE_MATCHES = 200;

/** Swaps that move the expected winrate by less than this are noise. */
const MIN_SWAP_GAIN = 0.005;

/** Inclusive rank tiers, 0 (Obscurus) to 11 (Eternus). `null` is every rank. */
export type RankRange = { minTier: number; maxTier: number } | null;

/** Tiers hold subranks 1 to 6; Obscurus has none and is badge 0. */
export const rankRangeBadges = (range: RankRange): BadgeRange =>
  range
    ? {
        minBadge: range.minTier === 0 ? 0 : range.minTier * 10 + 1,
        maxBadge: range.maxTier * 10 + 6,
      }
    : null;

type CombRecord = { wins: number; matches: number };

/** Records keyed by their sorted hero ids, e.g. `"10,11,13"`. */
export type CombIndex = Map<string, CombRecord>;

const MAX_PACKED_HERO_ID = 65_535;
const PACK_RADIX = 65_536;

const packPair = (a: number, b: number): number =>
  a < b ? a * PACK_RADIX + b : b * PACK_RADIX + a;

const packTrio = (a: number, b: number, c: number): number => {
  let x = a;
  let y = b;
  let z = c;
  if (x > y) {
    const tmp = x;
    x = y;
    y = tmp;
  }
  if (y > z) {
    const tmp = y;
    y = z;
    z = tmp;
  }
  if (x > y) {
    const tmp = x;
    x = y;
    y = tmp;
  }
  return (x * PACK_RADIX + y) * PACK_RADIX + z;
};

type PackedCombCache = {
  size: number;
  packed: Map<number, CombRecord> | null;
};

const packedCombCaches = new WeakMap<CombIndex, PackedCombCache>();

const getPackedIndex = (
  index: CombIndex,
  arity: 2 | 3,
): Map<number, CombRecord> | null => {
  const cached = packedCombCaches.get(index);
  if (cached && cached.size === index.size) {
    return cached.packed;
  }

  const packed = new Map<number, CombRecord>();
  for (const [key, record] of index) {
    const parts = key.split(",");
    if (parts.length !== arity) continue;
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    if (
      !Number.isInteger(a) ||
      a < 0 ||
      a > MAX_PACKED_HERO_ID ||
      !Number.isInteger(b) ||
      b < 0 ||
      b > MAX_PACKED_HERO_ID
    ) {
      packedCombCaches.set(index, { size: index.size, packed: null });
      return null;
    }
    if (arity === 2) {
      packed.set(packPair(a, b), record);
    } else {
      const c = Number(parts[2]);
      if (!Number.isInteger(c) || c < 0 || c > MAX_PACKED_HERO_ID) {
        packedCombCaches.set(index, { size: index.size, packed: null });
        return null;
      }
      packed.set(packTrio(a, b, c), record);
    }
  }

  packedCombCaches.set(index, { size: index.size, packed });
  return packed;
};

const lookupPair = (
  pairs: CombIndex,
  packedPairs: Map<number, CombRecord> | null,
  a: number,
  b: number,
): CombRecord | undefined =>
  packedPairs
    ? packedPairs.get(packPair(a, b))
    : pairs.get(a < b ? `${a},${b}` : `${b},${a}`);

const lookupTrio = (
  trios: CombIndex,
  packedTrios: Map<number, CombRecord> | null,
  a: number,
  b: number,
  c: number,
): CombRecord | undefined => {
  if (packedTrios) {
    return packedTrios.get(packTrio(a, b, c));
  }
  let x = a;
  let y = b;
  let z = c;
  if (x > y) {
    const tmp = x;
    x = y;
    y = tmp;
  }
  if (y > z) {
    const tmp = y;
    y = z;
    z = tmp;
  }
  if (x > y) {
    const tmp = x;
    x = y;
    y = tmp;
  }
  return trios.get(`${x},${y},${z}`);
};

const combKey = (heroIds: number[]) =>
  [...heroIds].sort((a, b) => a - b).join(",");

export const indexCombs = (combs: HeroCombStats[]): CombIndex => {
  const index: CombIndex = new Map();
  for (const comb of combs) {
    const key = combKey(comb.hero_ids);
    const total = index.get(key) ?? { wins: 0, matches: 0 };
    total.wins += comb.wins;
    total.matches += comb.matches;
    index.set(key, total);
  }
  return index;
};

export interface LineupStat {
  winrate: number;
  /** Matches as exactly this lineup; null for an estimate. */
  matches: number | null;
  /** Matches behind the winrate: the exact count, or the trios' total. */
  sample: number;
  isEstimate: boolean;
}

const lineupStatFast = (
  lineup: number[],
  pairs: CombIndex,
  trios: CombIndex,
  packedPairs: Map<number, CombRecord> | null,
  packedTrios: Map<number, CombRecord> | null,
): LineupStat | null => {
  const len = lineup.length;
  if (len < 2) return null;
  if (len === 2) {
    const record = lookupPair(pairs, packedPairs, lineup[0], lineup[1]);
    return record && record.matches > 0
      ? {
          winrate: record.wins / record.matches,
          matches: record.matches,
          sample: record.matches,
          isEstimate: false,
        }
      : null;
  }
  if (len === 3) {
    const record = lookupTrio(
      trios,
      packedTrios,
      lineup[0],
      lineup[1],
      lineup[2],
    );
    return record && record.matches > 0
      ? {
          winrate: record.wins / record.matches,
          matches: record.matches,
          sample: record.matches,
          isEstimate: false,
        }
      : null;
  }

  let wins = 0;
  let matches = 0;
  for (let i = 0; i < len - 2; i++) {
    const a = lineup[i];
    for (let j = i + 1; j < len - 1; j++) {
      const b = lineup[j];
      for (let k = j + 1; k < len; k++) {
        const record = lookupTrio(trios, packedTrios, a, b, lineup[k]);
        if (record) {
          wins += record.wins;
          matches += record.matches;
        }
      }
    }
  }
  return matches > 0
    ? {
        winrate: wins / matches,
        matches: null,
        sample: matches,
        isEstimate: true,
      }
    : null;
};

/**
 * Pairs and trios have exact records. deadlock-api cannot hand out every set
 * of four or more in one request, so a larger lineup is estimated from the
 * trios inside it, weighted by how often each was played.
 */
export const lineupStat = (
  lineup: number[],
  pairs: CombIndex,
  trios: CombIndex,
): LineupStat | null =>
  lineupStatFast(
    lineup,
    pairs,
    trios,
    lineup.length === 2 ? getPackedIndex(pairs, 2) : null,
    lineup.length >= 3 ? getPackedIndex(trios, 3) : null,
  );

/**
 * Every lineup the game can hand the party: one pick per player, and never the
 * same hero twice. Players without a pick yet are left out.
 */
export const partyLineups = (members: number[][]): number[][] =>
  members
    .filter((picks) => picks.length > 0)
    .reduce<number[][]>(
      (lineups, picks) =>
        lineups.flatMap((lineup) =>
          picks
            .filter((heroId) => !lineup.includes(heroId))
            .map((heroId) => lineup.concat(heroId)),
        ),
      [[]],
    );

export interface RatedLineup {
  heroIds: number[];
  stat: LineupStat | null;
}

export interface PartyOdds {
  lineups: RatedLineup[];
  /** Mean winrate over the lineups with data, each counted the same. */
  expected: number | null;
  isEstimate: boolean;
}

/**
 * What the party can expect, best lineup first. The game does not say how it
 * picks among a player's heroes, so every lineup counts the same.
 */
export const partyOdds = (
  members: number[][],
  pairs: CombIndex,
  trios: CombIndex,
): PartyOdds => {
  const packedPairs = getPackedIndex(pairs, 2);
  const packedTrios = getPackedIndex(trios, 3);
  const rawLineups = partyLineups(members);
  const lineups: RatedLineup[] = [];
  let winrateSum = 0;
  let ratedCount = 0;
  let isEstimate = false;

  for (let i = 0; i < rawLineups.length; i++) {
    const heroIds = rawLineups[i];
    const stat = lineupStatFast(
      heroIds,
      pairs,
      trios,
      packedPairs,
      packedTrios,
    );
    lineups.push({ heroIds, stat });
    if (stat) {
      winrateSum += stat.winrate;
      ratedCount++;
      if (stat.isEstimate) isEstimate = true;
    }
  }

  lineups.sort((a, b) => (b.stat?.winrate ?? -1) - (a.stat?.winrate ?? -1));
  return {
    lineups,
    expected: ratedCount > 0 ? winrateSum / ratedCount : null,
    isEstimate,
  };
};

export interface PickAdvice {
  /** The pick to give up; null when the player has a free slot. */
  replace: number | null;
  heroId: number;
  /** Change to the party's expected winrate. */
  gain: number;
}

interface HeroEvaluation {
  winrateSum: number;
  ratedCount: number;
  hasSolid: boolean;
}

/**
 * The one change to a player's picks that lifts the party's expected winrate
 * most: filling a free slot, or else swapping out their weakest pick. Null
 * when no hero would help.
 */
export const pickAdvice = (
  members: number[][],
  memberIndex: number,
  candidates: number[],
  pairs: CombIndex,
  trios: CombIndex,
): PickAdvice | null => {
  const picks = members[memberIndex] ?? [];
  if (picks.length === 0) return null;

  const otherMembers: number[][] = [];
  for (let i = 0; i < members.length; i++) {
    if (i !== memberIndex && members[i].length > 0) {
      otherMembers.push(members[i]);
    }
  }
  const otherCount = otherMembers.length;
  if (otherCount === 0) return null;

  const partialLineups = partyLineups(otherMembers);
  if (partialLineups.length === 0) return null;

  const packedPairs = otherCount === 1 ? getPackedIndex(pairs, 2) : null;
  const packedTrios = otherCount >= 2 ? getPackedIndex(trios, 3) : null;

  // Precompute the base trio totals inside each partial lineup once so each
  // candidate hero only adds the trios that include it.
  const baseWins =
    otherCount >= 3 ? new Float64Array(partialLineups.length) : null;
  const baseMatches =
    otherCount >= 3 ? new Float64Array(partialLineups.length) : null;
  if (baseWins && baseMatches) {
    for (let idx = 0; idx < partialLineups.length; idx++) {
      const partial = partialLineups[idx];
      let wins = 0;
      let matches = 0;
      for (let i = 0; i < otherCount - 2; i++) {
        const a = partial[i];
        for (let j = i + 1; j < otherCount - 1; j++) {
          const b = partial[j];
          for (let k = j + 1; k < otherCount; k++) {
            const record = lookupTrio(trios, packedTrios, a, b, partial[k]);
            if (record) {
              wins += record.wins;
              matches += record.matches;
            }
          }
        }
      }
      baseWins[idx] = wins;
      baseMatches[idx] = matches;
    }
  }

  const heroCache = new Map<number, HeroEvaluation>();
  const evalHero = (heroId: number): HeroEvaluation => {
    const cached = heroCache.get(heroId);
    if (cached) return cached;

    let winrateSum = 0;
    let ratedCount = 0;
    let hasSolid = false;

    for (let idx = 0; idx < partialLineups.length; idx++) {
      const partial = partialLineups[idx];
      let duplicate = false;
      for (let i = 0; i < otherCount; i++) {
        if (partial[i] === heroId) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) continue;

      if (otherCount === 1) {
        const record = lookupPair(pairs, packedPairs, partial[0], heroId);
        if (record && record.matches > 0) {
          winrateSum += record.wins / record.matches;
          ratedCount++;
          if (record.matches >= LOW_SAMPLE_MATCHES) hasSolid = true;
        }
      } else if (otherCount === 2) {
        const record = lookupTrio(
          trios,
          packedTrios,
          partial[0],
          partial[1],
          heroId,
        );
        if (record && record.matches > 0) {
          winrateSum += record.wins / record.matches;
          ratedCount++;
          if (record.matches >= LOW_SAMPLE_MATCHES) hasSolid = true;
        }
      } else if (baseWins && baseMatches) {
        let wins = baseWins[idx];
        let matches = baseMatches[idx];
        for (let i = 0; i < otherCount - 1; i++) {
          const a = partial[i];
          for (let j = i + 1; j < otherCount; j++) {
            const record = lookupTrio(
              trios,
              packedTrios,
              a,
              partial[j],
              heroId,
            );
            if (record) {
              wins += record.wins;
              matches += record.matches;
              if (record.matches >= LOW_SAMPLE_MATCHES) hasSolid = true;
            }
          }
        }
        if (matches > 0) {
          winrateSum += wins / matches;
          ratedCount++;
        }
      }
    }

    const evaluation = { winrateSum, ratedCount, hasSolid };
    heroCache.set(heroId, evaluation);
    return evaluation;
  };

  let totalSum = 0;
  let totalCount = 0;
  for (const heroId of picks) {
    const evalResult = evalHero(heroId);
    totalSum += evalResult.winrateSum;
    totalCount += evalResult.ratedCount;
  }
  if (totalCount === 0) return null;
  const current = totalSum / totalCount;

  let replace: number | null = null;
  if (picks.length >= MAX_PICKS) {
    let bestWithout = Number.NEGATIVE_INFINITY;
    for (const heroId of picks) {
      let withoutSum = 0;
      let withoutCount = 0;
      for (const pick of picks) {
        if (pick === heroId) continue;
        const evalResult = evalHero(pick);
        withoutSum += evalResult.winrateSum;
        withoutCount += evalResult.ratedCount;
      }
      const without = withoutCount > 0 ? withoutSum / withoutCount : 0;
      // The weakest pick is the one the party does best without.
      if (without > bestWithout) {
        bestWithout = without;
        replace = heroId;
      }
    }
  }

  let keptSum = 0;
  let keptCount = 0;
  for (const pick of picks) {
    if (pick === replace) continue;
    const evalResult = evalHero(pick);
    keptSum += evalResult.winrateSum;
    keptCount += evalResult.ratedCount;
  }

  let best: PickAdvice | null = null;
  for (const heroId of candidates) {
    if (picks.includes(heroId)) continue;
    const cand = evalHero(heroId);
    // Lineups without data leave the mean, so a hero this player has no
    // record on would look like a gain just for dropping the pick it replaces.
    if (!cand.hasSolid) continue;
    const nextCount = keptCount + cand.ratedCount;
    if (nextCount === 0) continue;
    const gain = (keptSum + cand.winrateSum) / nextCount - current;
    if (gain >= MIN_SWAP_GAIN && (!best || gain > best.gain)) {
      best = { replace, heroId, gain };
    }
  }
  return best;
};
