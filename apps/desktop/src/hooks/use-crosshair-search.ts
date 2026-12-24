import type { PublishedCrosshairDto } from "@deadlock-mods/shared";
import Fuse, { type IFuseOptions } from "fuse.js";
import { useCallback, useMemo } from "react";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { SortType } from "@/lib/constants";
import { usePersistedStore } from "@/lib/store";

type UseCrosshairSearchProps = {
  data: PublishedCrosshairDto[];
};

const CROSSHAIR_FUSE_OPTIONS: IFuseOptions<PublishedCrosshairDto> = {
  keys: ["name", "description", "tags", "userName"],
  shouldSort: true,
  useExtendedSearch: true,
};

export const useCrosshairSearch = ({ data }: UseCrosshairSearchProps) => {
  const crosshairFilters = usePersistedStore((state) => state.crosshairFilters);
  const updateCrosshairFilters = usePersistedStore(
    (state) => state.updateCrosshairFilters,
  );
  const query = crosshairFilters.searchQuery || "";
  const debouncedQuery = useDebouncedValue(query, 300);
  const sortType = crosshairFilters.currentSort;
  const hasQuery = debouncedQuery.trim().length > 0;

  const fuse = useMemo(
    () => (hasQuery ? new Fuse(data, CROSSHAIR_FUSE_OPTIONS) : null),
    [data, hasQuery],
  );

  const search = useCallback(
    (q: string) => {
      if (!q || !q.trim()) {
        return sortCrosshairs(data, sortType);
      }
      const index = fuse ?? new Fuse(data, CROSSHAIR_FUSE_OPTIONS);
      const results = index.search(q);
      const items = results.map((result) => result.item);
      return sortCrosshairs(items, sortType);
    },
    [fuse, data, sortType],
  );

  const results = useMemo(
    () => search(debouncedQuery),
    [search, debouncedQuery],
  );

  const setQuery = (newQuery: string) => {
    updateCrosshairFilters({ searchQuery: newQuery });
  };

  const setSortType = (newSortType: SortType) => {
    updateCrosshairFilters({ currentSort: newSortType });
  };

  return {
    search,
    query,
    setQuery,
    results,
    sortType,
    setSortType,
  };
};

function sortCrosshairs(
  crosshairs: PublishedCrosshairDto[],
  sortType: SortType,
): PublishedCrosshairDto[] {
  const sorted = [...crosshairs];

  switch (sortType) {
    case "default":
      return sorted;
    case "last updated":
      return sorted.sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
    case "download count":
      return sorted.sort((a, b) => b.downloads - a.downloads);
    case "rating":
      return sorted.sort((a, b) => b.likes - a.likes);
    case "release date":
      return sorted.sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    default:
      return sorted;
  }
}
