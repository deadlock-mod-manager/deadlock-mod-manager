import { analytics } from "@/lib/analytics";
import { modContentType, type ModEntryPoint } from "@/lib/analytics/schema";
import type { ModDto } from "@deadlock-mods/shared";
import { Badge } from "@deadlock-mods/ui/components/badge";
import { Card } from "@deadlock-mods/ui/components/card";
import { CalendarIcon, DownloadIcon, HeartIcon } from "@deadlock-mods/ui/icons";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import AudioPlayerPreview from "@/components/mod-management/audio-player-preview";
import { ModUpdateBadge } from "@/components/mod-management/mod-update-badges";
import { ObsoleteModWarning } from "@/components/mod-management/obsolete-mod-warning";
import { OutdatedModWarning } from "@/components/mod-management/outdated-mod-warning";
import { useConfigListing } from "@/hooks/performance/use-config-listing";
import { useThemeOverride } from "@/components/providers/theme-overrides";
import ModCardSkeleton from "@/components/skeletons/mod-card";
import { useModHasUpdate } from "@/hooks/use-check-updates";
import { useModDetailHoverPrefetch } from "@/hooks/use-mod-detail-hover-prefetch";
import { useNSFWBlur } from "@/hooks/use-nsfw-blur";
import type {
  AuthorNavigationTarget,
  CuratedCollectionNavigationTarget,
  ModsCollection,
} from "@/lib/mods/mod-detail-navigation";
import { prefetchModDetail } from "@/lib/mods/mod-detail-prefetch";
import { getModCoverImage } from "@/lib/mods/mod-images";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod, selectStoreFilters } from "@/lib/store/selectors";
import { cn, isModOutdated, isUpdatedRecently } from "@/lib/utils";
import { ModStatus } from "@/types/mods";
import FavoriteButton from "./favorite-button";
import ModButton from "./mod-button";
import { NSFWBlur } from "./nsfw-blur";
import { isNativeSourceMod } from "@/lib/mod-sources";
import type { NativeSourceProvenance } from "@/types/generated/NativeSourceProvenance";
import { ModSourceIcon } from "@/components/shared/mod-source-icon";

interface CatalogListModCardProps {
  mod?: ModDto & { source?: NativeSourceProvenance };
  readOnly?: boolean;
  collection?: ModsCollection;
  author?: AuthorNavigationTarget;
  curatedCollection?: CuratedCollectionNavigationTarget;
  builtIn?: { onAdd: () => Promise<void>; onOpen: () => void };
}

const cardEntryPoint = (
  {
    collection = "mods",
    author,
    curatedCollection,
  }: CatalogListModCardProps,
  searching: boolean,
): ModEntryPoint => {
  if (curatedCollection) return "collection";
  if (author) return "author";
  if (collection === "dashboard") return "featured";
  if (collection === "library") return "library";
  if (collection === "skins") return "skins";
  return searching ? "search" : "catalog";
};

const CatalogListModCard = memo((props: CatalogListModCardProps) => {
  const {
    mod,
    readOnly = false,
    collection = "mods",
    author,
    curatedCollection,
    builtIn,
  } = props;
  const { t } = useTranslation();
  const localMod = usePersistedStore((state) =>
    findLocalMod(state.localMods, mod?.remoteId),
  );
  const hasUpdate = useModHasUpdate(localMod);
  const showModUpdateBadges = usePersistedStore(
    (state) => state.showModUpdateBadges,
  );
  const searching = usePersistedStore(
    (state) => !!selectStoreFilters(state, collection === "maps").searchQuery,
  );
  const CardWrapper = useThemeOverride("cardWrapper");

  const status = localMod?.status;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { shouldBlur, handleNSFWToggle, nsfwSettings } = useNSFWBlur(mod);
  const hoverPrefetch = useModDetailHoverPrefetch(
    readOnly || builtIn ? undefined : mod?.remoteId,
  );
  const configListingKind = useConfigListing(mod);

  if (!mod) {
    return <ModCardSkeleton />;
  }

  const native = isNativeSourceMod(mod.remoteId) || !!builtIn;
  const isOutdated =
    !native && isModOutdated(mod) && configListingKind !== "confirmed";

  const entryPoint = cardEntryPoint(props, searching);
  const openModDetail = () => {
    if (builtIn) {
      builtIn.onOpen();
      return;
    }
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
        analyticsEntryPoint: entryPoint,
      },
    });
  };

  const modAuthorId = mod.modAuthorId;
  const showAuthorLink = !readOnly && modAuthorId !== null && !author;
  const coverImage = getModCoverImage(mod);

  const cardContent = (
    <Card
      className={cn(
        "group/row flex items-center gap-4 overflow-hidden pr-3 shadow-none border",
        !readOnly && "cursor-pointer hover:bg-muted/40",
      )}
      onPointerEnter={hoverPrefetch.onPointerEnter}
      onPointerLeave={hoverPrefetch.onPointerLeave}
      onClick={
        readOnly
          ? undefined
          : (e) => {
              e.stopPropagation();
              openModDetail();
            }
      }>
      <div className='relative h-16 w-28 shrink-0'>
        {mod.isAudio ? (
          <AudioPlayerPreview
            audioUrl={mod.audioUrl || ""}
            onPlayClick={(e) => e.stopPropagation()}
            variant='compact'
          />
        ) : coverImage ? (
          <NSFWBlur
            blurStrength={nsfwSettings.blurStrength}
            className='h-full w-full overflow-hidden'
            disableBlur={nsfwSettings.disableBlur}
            isNSFW={shouldBlur}
            onToggleVisibility={handleNSFWToggle}>
            <img
              alt={mod.name}
              className='h-full w-full object-cover transition-transform duration-300 ease-out group-hover/row:scale-105'
              decoding='async'
              height='64'
              loading='lazy'
              src={coverImage}
              width='112'
            />
          </NSFWBlur>
        ) : (
          <div className='flex h-full w-full items-center justify-center bg-muted'>
            <DownloadIcon className='h-5 w-5 text-muted-foreground' />
          </div>
        )}
      </div>

      <div className='min-w-0 flex-1 py-2'>
        <h3 className='truncate font-semibold leading-tight' title={mod.name}>
          {mod.name}
        </h3>
        <div className='mt-0.5 flex min-w-0 flex-wrap items-center gap-1.5 text-muted-foreground text-sm'>
          {mod.isMap && (
            <Badge variant='secondary' className='text-xs'>
              {t("mods.mapBadge")}
            </Badge>
          )}
          {showAuthorLink ? (
            <button
              aria-label={t("mods.showMoreByAuthor", { author: mod.author })}
              className='truncate rounded-sm underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
              onClick={(event) => {
                event.stopPropagation();
                navigate(`/authors/${modAuthorId}`, {
                  state: { collection },
                });
              }}
              title={t("mods.showMoreByAuthor", { author: mod.author })}
              type='button'>
              {t("mods.by")} {mod.author}
            </button>
          ) : (
            <span className='truncate' title={mod.author}>
              {t("mods.by")} {mod.author}
            </span>
          )}
          <ModSourceIcon
            source={mod.source ?? localMod?.source}
            local={mod.remoteId.startsWith("local-")}
          />
        </div>
      </div>

      <div className='hidden min-w-0 shrink-0 items-center gap-3 text-muted-foreground text-xs sm:flex'>
        {!native && (
          <>
            <div className='flex items-center gap-1'>
              <DownloadIcon className='h-3 w-3 shrink-0' />
              <span>{mod.downloadCount.toLocaleString()}</span>
            </div>
            {mod.likes > 0 && (
              <div className='flex items-center gap-1'>
                <HeartIcon className='h-3 w-3 shrink-0' />
                <span>{mod.likes.toLocaleString()}</span>
              </div>
            )}
          </>
        )}
        {(!native || mod.remoteUpdatedAt.getTime() !== 0) && (
          <div className='flex items-center gap-1'>
            <CalendarIcon className='h-3 w-3 shrink-0' />
            <span title={format(new Date(mod.remoteUpdatedAt), "PPP")}>
              {format(new Date(mod.remoteUpdatedAt), "MMM d, yyyy")}
            </span>
          </div>
        )}
      </div>

      <div className='flex min-w-0 flex-wrap items-center justify-end gap-1 empty:hidden'>
        {status === ModStatus.Installed && (
          <Badge className='text-xs'>{t("modStatus.installed")}</Badge>
        )}
        {mod.isObsolete && <ObsoleteModWarning variant='indicator' />}
        {isOutdated && <OutdatedModWarning variant='indicator' />}
        {showModUpdateBadges && (isUpdatedRecently(mod) || hasUpdate) && (
          <ModUpdateBadge mod={mod} hasUpdate={hasUpdate} className='text-xs' />
        )}
      </div>

      {!readOnly && (
        <div className='flex shrink-0 items-center gap-1'>
          {!builtIn && (
            <FavoriteButton
              className='opacity-100 border-border/60 bg-secondary/80 text-foreground hover:bg-secondary'
              remoteId={mod.remoteId}
            />
          )}
          <ModButton
            remoteMod={mod}
            variant='iconOnly'
            analyticsEntryPoint={entryPoint}
            onAdd={builtIn?.onAdd}
          />
        </div>
      )}
    </Card>
  );

  if (CardWrapper) {
    return <CardWrapper>{cardContent}</CardWrapper>;
  }

  return cardContent;
});

CatalogListModCard.displayName = "CatalogListModCard";

export default CatalogListModCard;
