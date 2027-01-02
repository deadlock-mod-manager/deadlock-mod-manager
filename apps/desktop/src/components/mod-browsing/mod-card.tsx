import type { ModDto } from "@deadlock-mods/shared";
import { Badge } from "@deadlock-mods/ui/components/badge";
import { Card, CardHeader, CardTitle } from "@deadlock-mods/ui/components/card";
import { CalendarIcon, DownloadIcon, HeartIcon } from "@deadlock-mods/ui/icons";
import { format } from "date-fns";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { ModFriendsBadge } from "@/components/friends/mod-friends-badge";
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
import { getModCoverImage } from "@/lib/mods/mod-images";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import { cn, isModOutdated, isUpdatedRecently } from "@/lib/utils";
import { ModStatus } from "@/types/mods";
import FavoriteButton from "./favorite-button";
import ModButton from "./mod-button";
import { NSFWBlur } from "./nsfw-blur";
import { isNativeSourceMod } from "@/lib/mod-sources";
import type { NativeSourceProvenance } from "@/types/generated/NativeSourceProvenance";
import { ModSourceIcon } from "@/components/shared/mod-source-icon";
import type { CatalogNavigationProps } from "@/lib/mods/mod-detail-navigation";
import { CatalogModAuthor } from "./catalog-mod-author";
import { useOpenCatalogMod } from "./use-open-catalog-mod";

interface ModCardProps extends CatalogNavigationProps {
  mod?: ModDto & { source?: NativeSourceProvenance };
  readOnly?: boolean;
  /** Built locally on first add; library actions use the standard mod control. */
  builtIn?: { onAdd: () => Promise<void>; onOpen: () => void };
}

const ModCard = memo((props: ModCardProps) => {
  const { mod, readOnly = false, collection = "mods", author, builtIn } = props;
  const { t } = useTranslation();
  const localMod = usePersistedStore((state) =>
    findLocalMod(state.localMods, mod?.remoteId),
  );
  const hasUpdate = useModHasUpdate(localMod);
  const showModUpdateBadges = usePersistedStore(
    (state) => state.showModUpdateBadges,
  );
  const CardWrapper = useThemeOverride("cardWrapper");

  const status = localMod?.status;
  const { entryPoint, openMod } = useOpenCatalogMod(props);
  const { shouldBlur, handleNSFWToggle, nsfwSettings } = useNSFWBlur(mod);
  const hoverPrefetch = useModDetailHoverPrefetch(
    readOnly || builtIn ? undefined : mod?.remoteId,
  );
  const configListingKind = useConfigListing(mod);

  if (!mod) {
    return <ModCardSkeleton />;
  }

  // Source listings and built-in mods have no provider metrics or patch dates.
  const native = isNativeSourceMod(mod.remoteId) || !!builtIn;
  // Config-only uploads do not contain VPKs a game patch can break.
  const isOutdated =
    !native && isModOutdated(mod) && configListingKind !== "confirmed";

  const openModDetail = () => (builtIn ? builtIn.onOpen() : openMod(mod));

  const coverImage = getModCoverImage(mod);

  const cardContent = (
    <Card
      className={cn(
        "group shadow-none border [contain:layout_style_paint] h-full",
        !readOnly && "cursor-pointer",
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
      <div className='relative'>
        {mod.isAudio ? (
          <AudioPlayerPreview
            audioUrl={mod.audioUrl || ""}
            onPlayClick={(e) => e.stopPropagation()}
            variant='default'
          />
        ) : coverImage ? (
          <NSFWBlur
            blurStrength={nsfwSettings.blurStrength}
            className='h-48 w-full overflow-hidden rounded-t-xl'
            disableBlur={nsfwSettings.disableBlur}
            isNSFW={shouldBlur}
            onToggleVisibility={handleNSFWToggle}>
            <img
              alt={mod.name}
              className='h-48 w-full object-cover'
              decoding='async'
              height='192'
              loading='lazy'
              src={coverImage}
              width='320'
            />
          </NSFWBlur>
        ) : (
          // Fallback for mods without images or audio
          <div className='flex h-48 w-full items-center justify-center rounded-t-xl bg-muted'>
            <div className='text-center text-muted-foreground'>
              <DownloadIcon className='mx-auto mb-2 h-12 w-12' />
              <p className='text-sm'>{t("mods.noPreviewAvailable")}</p>
            </div>
          </div>
        )}
        {!readOnly && !builtIn && (
          <>
            {/* Leaves room for the favorite star while that shows. A blurred
                cover's Show/Hide control takes the corner above. */}
            <ModFriendsBadge
              className={cn(
                "absolute left-2 z-10 max-w-[calc(100%-1rem)] group-focus-within:max-w-[calc(100%-3.5rem)] group-hover:max-w-[calc(100%-3.5rem)] group-has-[[aria-pressed=true]]:max-w-[calc(100%-3.5rem)]",
                shouldBlur && !nsfwSettings.disableBlur ? "top-11" : "top-2",
              )}
              remoteId={mod.remoteId}
            />
            <FavoriteButton
              className='absolute top-2 right-2 z-10'
              remoteId={mod.remoteId}
            />
          </>
        )}
        {(status === ModStatus.Installed ||
          mod.isObsolete ||
          isOutdated ||
          (showModUpdateBadges && (isUpdatedRecently(mod) || hasUpdate))) && (
          <div className='pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-end gap-1 bg-gradient-to-t from-black/60 to-transparent px-2 pb-2 pt-6'>
            {status === ModStatus.Installed && (
              <Badge>{t("modStatus.installed")}</Badge>
            )}
            {mod.isObsolete && <ObsoleteModWarning variant='indicator' />}
            {isOutdated && <OutdatedModWarning variant='indicator' />}
            <ModUpdateBadge mod={mod} hasUpdate={hasUpdate} />
          </div>
        )}
      </div>
      <CardHeader className='px-3 py-4'>
        <div className='flex items-start justify-between'>
          <div className='flex w-full flex-col gap-3'>
            <div className='space-y-1'>
              <CardTitle
                className='overflow-clip text-ellipsis text-nowrap leading-tight'
                title={mod.name}>
                {mod.name}
              </CardTitle>
              <div className='flex flex-wrap items-center gap-1.5'>
                {mod.isMap && (
                  <Badge variant='secondary'>{t("mods.mapBadge")}</Badge>
                )}
                <CatalogModAuthor
                  collection={collection}
                  linked={!readOnly && !author}
                  mod={mod}
                />
                <ModSourceIcon
                  source={mod.source ?? localMod?.source}
                  local={mod.remoteId.startsWith("local-")}
                />
              </div>
            </div>

            <div className='flex flex-row justify-between'>
              <div className='flex flex-col gap-1.5'>
                {!native && (
                  <div className='flex items-center gap-1.5 text-muted-foreground text-xs'>
                    <div className='flex items-center gap-1.5'>
                      <DownloadIcon className='h-3 w-3 flex-shrink-0' />
                      <span>{mod.downloadCount.toLocaleString()}</span>
                    </div>
                    {mod.likes > 0 && (
                      <div className='flex items-center gap-1.5'>
                        <HeartIcon className='ml-2 h-3 w-3 flex-shrink-0' />
                        <span>{mod.likes.toLocaleString()}</span>
                      </div>
                    )}
                  </div>
                )}
                {(!native || mod.remoteUpdatedAt.getTime() !== 0) && (
                  <div className='flex items-center gap-1.5 text-muted-foreground text-xs'>
                    <CalendarIcon className='h-3 w-3 flex-shrink-0' />
                    <span title={format(new Date(mod.remoteUpdatedAt), "PPP")}>
                      {format(new Date(mod.remoteUpdatedAt), "MMM d, yyyy")}
                    </span>
                  </div>
                )}
              </div>
              {!readOnly && (
                <ModButton
                  remoteMod={mod}
                  variant='iconOnly'
                  analyticsEntryPoint={entryPoint}
                  onAdd={builtIn?.onAdd}
                />
              )}
            </div>
          </div>
        </div>
      </CardHeader>
    </Card>
  );

  if (CardWrapper) {
    return <CardWrapper>{cardContent}</CardWrapper>;
  }

  return cardContent;
});

ModCard.displayName = "ModCard";

export default ModCard;
