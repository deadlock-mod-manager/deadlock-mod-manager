import { useQuery } from "@tanstack/react-query";
import {
  CATALOG_QUERY_DEFAULTS,
  queryGameBananaCatalog,
} from "@/lib/gamebanana-catalog";
import { usePersistedStore } from "@/lib/store";

/** Names of squad skins from the library, else the catalog; null while unknown. */
export const useModNames = (remoteIds: readonly string[]) => {
  const localMods = usePersistedStore((state) => state.localMods);
  const ids = [...new Set(remoteIds)].sort();
  const catalog = useQuery({
    queryKey: ["squads", "mod-names", ids],
    queryFn: async () => {
      const page = await queryGameBananaCatalog({
        ...CATALOG_QUERY_DEFAULTS,
        favorites: ids,
      });
      return new Map(page.items.map((mod) => [mod.remoteId, mod.name]));
    },
    // The favorites filter matches everything when empty.
    enabled: ids.length > 0,
    meta: { skipGlobalErrorHandler: true },
  });

  return (remoteId: string): string | null =>
    localMods.find((mod) => mod.remoteId === remoteId)?.name ??
    catalog.data?.get(remoteId) ??
    null;
};
