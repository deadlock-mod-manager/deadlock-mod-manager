import type { ModDto } from "@deadlock-mods/shared";
import { useMemo } from "react";
import {
  MOD_CATEGORY_ORDER,
  ModCategory,
  TRENDING_LIMIT,
  TRENDING_WINDOW_DAYS,
} from "@/lib/constants";

const MIN_RECENT_BEFORE_FALLBACK = 4;
const DAY_MS = 24 * 60 * 60 * 1000;
// Matches the catalog's `trending` sort, so the candidates it fetches are the
// ones ranked highest here.
const AGE_OFFSET_DAYS = 2;

export type TrendingByCategory = Record<string, ModDto[]>;

/**
 * Groups mods into per-category "trending" lists: mods released within
 * `TRENDING_WINDOW_DAYS`, ranked by downloads per day since release. Falls back
 * to ranking every mod in the category the same way when too few are recent.
 */
export const useTrendingByCategory = (
  mods: ModDto[] | undefined,
  options?: { now?: Date; limit?: number },
): TrendingByCategory => {
  return useMemo(() => {
    if (!mods || mods.length === 0) return {};

    const limit = options?.limit ?? TRENDING_LIMIT;
    const nowMs = (options?.now ?? new Date()).getTime();
    const cutoff = nowMs - TRENDING_WINDOW_DAYS * DAY_MS;
    const predefined = new Set<string>(Object.values(ModCategory));

    const buckets: TrendingByCategory = {};
    for (const category of MOD_CATEGORY_ORDER) {
      buckets[category] = [];
    }

    const grouped = new Map<string, ModDto[]>();
    for (const mod of mods) {
      if (!mod.downloadable) continue;
      const key = predefined.has(mod.category)
        ? mod.category
        : ModCategory.OTHER_MISC;
      const list = grouped.get(key);
      if (list) {
        list.push(mod);
      } else {
        grouped.set(key, [mod]);
      }
    }

    for (const [category, list] of grouped) {
      const ranked = list
        .map((mod) => {
          const addedMs = new Date(mod.remoteAddedAt).getTime();
          const ageDays = Math.max(0, (nowMs - addedMs) / DAY_MS);
          return {
            mod,
            addedMs,
            score: mod.downloadCount / (ageDays + AGE_OFFSET_DAYS),
          };
        })
        .sort((a, b) => b.score - a.score);
      const sorted = ranked.map(({ mod }) => mod);
      const recent = ranked
        .filter(({ addedMs }) => addedMs >= cutoff)
        .map(({ mod }) => mod);
      const picks =
        recent.length >= MIN_RECENT_BEFORE_FALLBACK ? recent : sorted;
      buckets[category] = picks.slice(0, limit);
    }

    return buckets;
  }, [mods, options?.now, options?.limit]);
};
