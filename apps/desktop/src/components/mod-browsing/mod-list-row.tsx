import type { ModDto } from "@deadlock-mods/shared";
import { Badge } from "@deadlock-mods/ui/components/badge";
import { Card } from "@deadlock-mods/ui/components/card";
import { CalendarIcon, DownloadIcon, HeartIcon } from "@deadlock-mods/ui/icons";
import { format } from "date-fns";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { ModFriendsBadge } from "@/components/friends/mod-friends-badge";
import { HeroIcon } from "@/components/heroes/hero-icon";
import AudioPlayerPreview from "@/components/mod-management/audio-player-preview";
import { ModUpdateBadge } from "@/components/mod-management/mod-update-badges";
import { ObsoleteModWarning } from "@/components/mod-management/obsolete-mod-warning";
import { ModSourceIcon } from "@/components/shared/mod-source-icon";
import { useModHasUpdate } from "@/hooks/use-check-updates";
import { useModDetailHoverPrefetch } from "@/hooks/use-mod-detail-hover-prefetch";
import { useNSFWBlur } from "@/hooks/use-nsfw-blur";
import type { ModsCollection } from "@/lib/mods/mod-detail-navigation";
import { getModCoverImage } from "@/lib/mods/mod-images";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import type { NativeSourceProvenance } from "@/types/generated/NativeSourceProvenance";
import { ModStatus } from "@/types/mods";
import { CatalogModAuthor } from "./catalog-mod-author";
import FavoriteButton from "./favorite-button";
import ModButton from "./mod-button";
import { NSFWBlur } from "./nsfw-blur";
import { SoundRowPlayback } from "./sound-row-playback";
import { useOpenCatalogMod } from "./use-open-catalog-mod";

type ModListRowProps = {
  mod: ModDto & { source?: NativeSourceProvenance };
  collection: ModsCollection;
};

const ModListRow = memo(({ mod, collection }: ModListRowProps) => {
  const { t } = useTranslation();
  const localMod = usePersistedStore((state) =>
    findLocalMod(state.localMods, mod.remoteId),
  );
  const hasUpdate = useModHasUpdate(localMod);
  const { entryPoint, openMod } = useOpenCatalogMod({ collection });
  const hoverPrefetch = useModDetailHoverPrefetch(mod.remoteId);
  const { shouldBlur, nsfwSettings } = useNSFWBlur(mod);
  const coverImage = getModCoverImage(mod);
  const updatedAt = new Date(mod.remoteUpdatedAt);
  const soundHero = mod.isAudio && mod.hero !== "None" ? mod.hero : null;

  return (
    <Card
      className='group relative flex h-14 cursor-pointer items-center gap-4 overflow-hidden pr-3 shadow-none transition-colors hover:bg-muted/40 has-[[data-playing]]:border-primary/25'
      onClick={() => openMod(mod)}
      onPointerEnter={hoverPrefetch.onPointerEnter}
      onPointerLeave={hoverPrefetch.onPointerLeave}>
      {mod.isAudio ? (
        <div className='h-full w-14 shrink-0'>
          <AudioPlayerPreview audioUrl={mod.audioUrl ?? ""} variant='compact' />
        </div>
      ) : coverImage ? (
        <NSFWBlur
          blurStrength={nsfwSettings.blurStrength}
          className='h-full w-[100px] shrink-0 overflow-hidden'
          disableBlur={nsfwSettings.disableBlur}
          isNSFW={shouldBlur}
          showControls={false}>
          <img
            alt={mod.name}
            className='h-full w-full object-cover'
            decoding='async'
            height='56'
            loading='lazy'
            src={coverImage}
            width='100'
          />
        </NSFWBlur>
      ) : (
        <div className='h-full w-[100px] shrink-0 bg-secondary' />
      )}

      <div className='min-w-0 flex-1'>
        <div className='flex min-w-0 items-center gap-2'>
          <h3 className='truncate font-semibold text-sm' title={mod.name}>
            {mod.name}
          </h3>
          {localMod?.status === ModStatus.Installed && (
            <Badge className='shrink-0'>{t("modStatus.installed")}</Badge>
          )}
          {mod.isMap && (
            <Badge className='shrink-0' variant='secondary'>
              {t("mods.mapBadge")}
            </Badge>
          )}
          {mod.isObsolete && <ObsoleteModWarning variant='indicator' />}
          <ModUpdateBadge
            className='shrink-0'
            hasUpdate={hasUpdate}
            mod={mod}
          />
          <ModFriendsBadge className='max-w-52' remoteId={mod.remoteId} />
        </div>
        <div className='flex min-w-0 items-center gap-1.5 text-muted-foreground text-sm'>
          <CatalogModAuthor collection={collection} linked mod={mod} />
          <ModSourceIcon source={mod.source ?? localMod?.source} />
          {soundHero && (
            <span className='ml-1.5 flex shrink-0 items-center gap-1.5'>
              <HeroIcon className='h-4 w-4' hero={soundHero} />
              {soundHero}
            </span>
          )}
        </div>
      </div>

      {mod.isAudio && mod.audioUrl && (
        <SoundRowPlayback audioUrl={mod.audioUrl} />
      )}

      <div className='hidden w-[88px] shrink-0 items-center gap-1.5 text-muted-foreground text-xs md:flex'>
        <DownloadIcon className='h-3 w-3 shrink-0' />
        <span>{mod.downloadCount.toLocaleString()}</span>
      </div>
      <div className='hidden w-14 shrink-0 items-center gap-1.5 text-muted-foreground text-xs md:flex'>
        <HeartIcon className='h-3 w-3 shrink-0' />
        <span>{mod.likes.toLocaleString()}</span>
      </div>
      <div className='hidden w-28 shrink-0 items-center gap-1.5 text-muted-foreground text-xs lg:flex'>
        <CalendarIcon className='h-3 w-3 shrink-0' />
        <span title={format(updatedAt, "PPP")}>
          {format(updatedAt, "MMM d, yyyy")}
        </span>
      </div>

      <div className='flex shrink-0 items-center gap-2'>
        <FavoriteButton remoteId={mod.remoteId} />
        <ModButton
          analyticsEntryPoint={entryPoint}
          remoteMod={mod}
          variant='iconOnly'
        />
      </div>
    </Card>
  );
});

ModListRow.displayName = "ModListRow";

export default ModListRow;
