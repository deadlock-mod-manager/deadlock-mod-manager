import type { ModDto } from "@deadlock-mods/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/components/providers/app";
import { analytics } from "@/lib/analytics";
import { modContentType, type ModEntryPoint } from "@/lib/analytics/schema";
import type { CatalogNavigationProps } from "@/lib/mods/mod-detail-navigation";
import { prefetchModDetail } from "@/lib/mods/mod-detail-prefetch";
import { usePersistedStore } from "@/lib/store";
import { selectStoreFilters } from "@/lib/store/selectors";

const catalogEntryPoint = (
  {
    collection = "mods",
    author,
    curatedCollection,
    friend,
  }: CatalogNavigationProps,
  searching: boolean,
): ModEntryPoint => {
  if (friend) return "friend";
  if (curatedCollection) return "collection";
  if (author) return "author";
  if (collection === "dashboard") return "featured";
  if (collection === "library") return "library";
  if (collection === "skins") return "skins";
  return searching ? "search" : "catalog";
};

export const useOpenCatalogMod = (props: CatalogNavigationProps) => {
  const { collection = "mods", author, curatedCollection, friend } = props;
  const { navigate } = useApp();
  const queryClient = useQueryClient();
  const searching = usePersistedStore(
    (state) => !!selectStoreFilters(state, collection === "maps").searchQuery,
  );
  const entryPoint = catalogEntryPoint(props, searching);

  const openMod = (mod: ModDto) => {
    analytics.track("catalog_item_opened", {
      mod_id: mod.remoteId,
      entry_point: entryPoint,
      content_type: modContentType(mod),
    });
    void prefetchModDetail(queryClient, mod.remoteId);
    navigate(`/mods/${mod.remoteId}`, {
      state: {
        collection,
        author,
        curatedCollection,
        friend,
        analyticsEntryPoint: entryPoint,
      },
    });
  };

  return { entryPoint, openMod };
};
