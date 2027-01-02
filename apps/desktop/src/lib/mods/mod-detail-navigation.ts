import type { ModEntryPoint } from "@/lib/analytics/schema";
import { friendModsPath } from "@/lib/squads/friend-mods-path";

const COLLECTION_NAVIGATION = {
  mods: { path: "/mods", labelKey: "mods.backToMods" },
  maps: { path: "/maps", labelKey: "modDetail.backToMaps" },
  library: { path: "/my-mods", labelKey: "modDetail.backToLibrary" },
  favorites: { path: "/favorites", labelKey: "modDetail.backToFavorites" },
  dashboard: { path: "/", labelKey: "modDetail.backToDashboard" },
  skins: { path: "/skins", labelKey: "modDetail.backToSkins" },
};

export type ModsCollection = keyof typeof COLLECTION_NAVIGATION;

interface NavigationTarget {
  id: string;
  name: string;
}

export interface CatalogNavigationProps {
  collection?: ModsCollection;
  friend?: NavigationTarget;
  author?: NavigationTarget;
  curatedCollection?: NavigationTarget;
}

export interface ModDetailNavigationState extends CatalogNavigationProps {
  collection: ModsCollection;
  analyticsEntryPoint?: ModEntryPoint;
}

const getBackTarget = ({
  collection,
  author,
  curatedCollection,
  friend,
}: ModDetailNavigationState) => {
  if (friend) {
    return {
      path: friendModsPath(friend.id),
      labelKey: "modDetail.backToFriendMods",
      labelValues: { friend: friend.name },
    };
  }
  if (author) {
    return {
      path: `/authors/${author.id}`,
      labelKey: "modDetail.backToAuthorMods",
      labelValues: { author: author.name },
    };
  }
  if (curatedCollection) {
    return {
      path: `/collections/${curatedCollection.id}`,
      labelKey: "modDetail.backToCollection",
      labelValues: { collection: curatedCollection.name },
    };
  }
  return {
    ...COLLECTION_NAVIGATION[collection],
    labelValues: {},
  };
};

export const getBackNavigation = (
  state: ModDetailNavigationState = { collection: "mods" },
) => ({
  ...getBackTarget(state),
  state: { collection: state.collection },
});
