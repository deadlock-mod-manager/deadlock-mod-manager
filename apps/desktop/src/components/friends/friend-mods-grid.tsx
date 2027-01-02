import type { FriendMods } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { SearchInput } from "@deadlock-mods/ui/components/search-input";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import ModCard from "@/components/mod-browsing/mod-card";
import { InlineMessage } from "@/components/shared/inline-message";
import { SteamFriendAvatar } from "@/components/squads/steam-friend-avatar";
import {
  CATALOG_QUERY_DEFAULTS,
  queryGameBananaCatalog,
} from "@/lib/gamebanana-catalog";
import type { ModsCollection } from "@/lib/mods/mod-detail-navigation";
import { MODS_LIST_QUERY_KEY } from "@/lib/mods/mod-query-cache";
import { filterHiddenNSFWItems } from "@/lib/mods/nsfw-visibility";
import { STALE_TIME_API } from "@/lib/query-constants";
import { usePersistedStore } from "@/lib/store";
import { FriendModsMessage } from "./friend-mods-message";

type FriendModsGridProps = {
  friend: FriendMods & { remoteIds: string[] };
  collection: ModsCollection;
};

/** A friend's mods as catalog cards, so each one can be opened or installed. */
export const FriendModsGrid = ({ friend, collection }: FriendModsGridProps) => {
  const { t } = useTranslation();
  const { name, remoteIds } = friend;
  const [search, setSearch] = useState("");
  const hideNSFW = usePersistedStore((state) => state.nsfwSettings.hideNSFW);
  const catalog = useQuery({
    // Under the mods list key, so a catalog sync refreshes it.
    queryKey: [...MODS_LIST_QUERY_KEY, "friend", remoteIds],
    queryFn: () =>
      queryGameBananaCatalog({
        ...CATALOG_QUERY_DEFAULTS,
        favorites: remoteIds,
      }),
    staleTime: STALE_TIME_API,
    meta: { skipGlobalErrorHandler: true },
  });

  if (catalog.isPending) {
    return (
      <p className='text-muted-foreground text-sm' role='status'>
        {t("friends.mods.loading")}
      </p>
    );
  }
  const retry = (
    <Button onClick={() => catalog.refetch()} variant='outline'>
      {t("errors.tryAgain")}
    </Button>
  );
  if (!catalog.data) {
    return (
      <FriendModsMessage title={t("friends.mods.loadFailed")}>
        {retry}
      </FriendModsMessage>
    );
  }

  const visible = filterHiddenNSFWItems(catalog.data.items, hideNSFW) ?? [];
  const hidden = remoteIds.length - visible.length;
  const term = search.trim().toLowerCase();
  const shown = visible.filter((mod) =>
    [mod.name, mod.author, mod.hero ?? ""].some((text) =>
      text.toLowerCase().includes(term),
    ),
  );

  return (
    <>
      <div className='mb-4 flex flex-wrap items-center gap-4'>
        <SteamFriendAvatar
          avatarUrl={friend.avatarUrl}
          className='size-10'
          name={name}
        />
        <div className='min-w-0 flex-1'>
          <h2 className='truncate font-semibold text-xl'>
            {t("friends.mods.title", { name })}
          </h2>
          <p className='text-muted-foreground text-sm'>
            {t("friends.mods.count", { count: visible.length })}
          </p>
          {hidden > 0 && (
            <p className='text-muted-foreground text-xs'>
              {t("friends.mods.hidden", { count: hidden })}
            </p>
          )}
        </div>
        <SearchInput
          className='w-72'
          id='friend-mods-search'
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t("friends.mods.search")}
          value={search}
        />
      </div>
      {catalog.isError && (
        <div className='mb-4 flex items-center gap-3'>
          <InlineMessage title={t("friends.mods.refreshFailed")} />
          {retry}
        </div>
      )}
      {shown.length === 0 ? (
        <FriendModsMessage
          title={
            term && visible.length > 0
              ? t("mods.noModsFound")
              : t("friends.mods.nothingToShow")
          }
        />
      ) : (
        <div
          className='grid grid-cols-1 gap-4 px-1 pr-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'
          data-testid='friend-mods'>
          {shown.map((mod) => (
            <ModCard
              collection={collection}
              friend={{ id: friend.userId, name }}
              key={mod.id}
              mod={mod}
            />
          ))}
        </div>
      )}
    </>
  );
};
