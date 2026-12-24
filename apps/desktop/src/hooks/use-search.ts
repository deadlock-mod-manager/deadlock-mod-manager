import Fuse, { type FuseOptionKey } from "fuse.js";
import { useCallback, useMemo, useRef } from "react";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { SortType } from "@/lib/constants";
import { usePersistedStore } from "@/lib/store";
import { sortMods } from "@/lib/utils";
import type { LocalMod } from "@/types/mods";

const FUSE_MOD_SEARCH_THRESHOLD = 0.35;

type SearchQueryState = {
  query: string;
  setQuery: (query: string) => void;
  sortType: SortType;
  setSortType: (sortType: SortType) => void;
};

type UseSearchProps<T> = {
  data: T[];
  keys: FuseOptionKey<T>[];
  queryState?: SearchQueryState;
  /** The query only changes once typing pauses, so it is searched right away. */
  settled?: boolean;
};

/**
 * Query and sort state, with the sort set aside while a search is active.
 * Views that search elsewhere (the catalog searches in SQLite) use this
 * directly so they don't build a Fuse index they never read.
 */
export const useSearchQueryState = (queryState?: SearchQueryState) => {
  const modsFilters = usePersistedStore((state) => state.modsFilters);
  const updateModsFilters = usePersistedStore(
    (state) => state.updateModsFilters,
  );
  const query = queryState?.query ?? modsFilters.searchQuery ?? "";
  const sortType = queryState?.sortType ?? modsFilters.currentSort;
  const preSearchSortRef = useRef<SortType | null>(null);

  const setQuery = useCallback(
    (newQuery: string) => {
      const trimmed = newQuery.trim();

      if (queryState) {
        if (trimmed && sortType !== SortType.DEFAULT) {
          preSearchSortRef.current = sortType;
          queryState.setSortType(SortType.DEFAULT);
          queryState.setQuery(newQuery);
          return;
        }

        if (!trimmed && preSearchSortRef.current) {
          const restored = preSearchSortRef.current;
          preSearchSortRef.current = null;
          queryState.setSortType(restored);
          queryState.setQuery(newQuery);
          return;
        }

        queryState.setQuery(newQuery);
        return;
      }

      if (trimmed && sortType !== SortType.DEFAULT) {
        preSearchSortRef.current = sortType;
        updateModsFilters({
          searchQuery: newQuery,
          currentSort: SortType.DEFAULT,
        });
      } else if (!trimmed && preSearchSortRef.current) {
        const restored = preSearchSortRef.current;
        preSearchSortRef.current = null;
        updateModsFilters({ searchQuery: newQuery, currentSort: restored });
      } else {
        updateModsFilters({ searchQuery: newQuery });
      }
    },
    [queryState, sortType, updateModsFilters],
  );

  const setSortType = useCallback(
    (newSortType: SortType) => {
      if (queryState) {
        queryState.setSortType(newSortType);
        return;
      }

      updateModsFilters({ currentSort: newSortType });
    },
    [queryState, updateModsFilters],
  );

  return {
    query,
    setQuery,
    sortType,
    setSortType,
  };
};

export const useSearch = <T = LocalMod>({
  data,
  keys,
  queryState,
  settled = false,
}: UseSearchProps<T>) => {
  const searchQueryState = useSearchQueryState(queryState);
  const { query, sortType } = searchQueryState;
  const debouncedQuery = useDebouncedValue(query, 300);
  const searchedQuery = settled ? query : debouncedQuery;

  const fuseCacheRef = useRef<{
    data: T[];
    keys: FuseOptionKey<T>[];
    fuse: Fuse<T>;
  } | null>(null);

  const getFuse = useCallback(() => {
    const cached = fuseCacheRef.current;
    if (cached && cached.data === data && cached.keys === keys) {
      return cached.fuse;
    }
    const fuse = new Fuse(data, {
      keys,
      threshold: FUSE_MOD_SEARCH_THRESHOLD,
      shouldSort: true,
      useExtendedSearch: true,
    });
    fuseCacheRef.current = { data, keys, fuse };
    return fuse;
  }, [data, keys]);

  const search = useCallback(
    (q: string) => {
      if (!q || !q.trim()) {
        return sortMods(data as LocalMod[], sortType);
      }
      const results = getFuse()
        .search(q)
        .map((result) => result.item) as LocalMod[];
      // DEFAULT sort preserves Fuse.js relevance order during search
      if (sortType === SortType.DEFAULT) {
        return results;
      }
      return sortMods(results, sortType);
    },
    [getFuse, data, sortType],
  );

  const results = useMemo(() => search(searchedQuery), [search, searchedQuery]);

  return {
    ...searchQueryState,
    search,
    results,
  };
};
