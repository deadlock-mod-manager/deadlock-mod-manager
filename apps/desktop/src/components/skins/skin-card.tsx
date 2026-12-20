import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { Lock } from "@deadlock-mods/ui/icons";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NSFWBlur } from "@/components/mod-browsing/nsfw-blur";
import { LocalModThumbnail } from "@/components/mod-management/local-mod-thumbnail";
import { ModOptionsButton } from "@/components/mod-management/mod-options-button";
import { LazyModOptionsDialog } from "@/components/my-mods/library/lazy-mod-options-dialog";
import { LibraryModAuthor } from "@/components/my-mods/library-mod-author";
import { HeroModActionsMenu } from "@/components/skins/hero-mod-actions-menu";
import {
  SkinCardShell,
  type SkinCardState,
} from "@/components/skins/skin-card-shell";
import { useModOptions } from "@/hooks/use-mod-options";
import { useNSFWBlur } from "@/hooks/use-nsfw-blur";
import { needsLocalThumbnail } from "@/lib/mods/local-preview-image";
import { getModCoverImage } from "@/lib/mods/mod-images";
import type { LocalMod } from "@/types/mods";

interface SkinCardProps extends SkinCardState {
  badge?: ReactNode;
  details?: ReactNode;
  mod: LocalMod;
  hero: string;
  onWear: () => void;
  onTakeOff?: () => void;
  onTogglePool?: () => void;
  onRemove?: () => void;
  onDelete?: () => void;
}

export const SkinCard = ({
  mod,
  hero,
  onRemove,
  onDelete,
  details,
  ...state
}: SkinCardProps) => {
  const { t } = useTranslation();
  const { shouldBlur, handleNSFWToggle, nsfwSettings } = useNSFWBlur(mod);
  const modOptions = useModOptions(mod);
  const coverImage = getModCoverImage(mod);
  const localThumbnail = needsLocalThumbnail(mod);
  // Only pool mode needs to say why a skin cannot be ticked.
  const showLocked = state.mode === "pool" && !state.canPool;

  return (
    <>
      <SkinCardShell
        {...state}
        actions={
          <>
            {!details && modOptions.showButton && (
              <ModOptionsButton
                activeCount={modOptions.activeVariantCount}
                className='shrink-0'
                onOpen={modOptions.open}
              />
            )}
            {onRemove && onDelete && (
              <HeroModActionsMenu
                className='h-9 w-9'
                disabled={state.disabled}
                hero={hero}
                onDelete={onDelete}
                onRemove={onRemove}
              />
            )}
          </>
        }
        description={
          details ??
          (showLocked ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <div className='flex items-center gap-1 truncate text-secondary-foreground'>
                  <Lock className='h-3 w-3 shrink-0' />
                  <span className='truncate'>
                    {t("skins.randomizer.cannotRandomize")}
                  </span>
                </div>
              </TooltipTrigger>
              <TooltipContent className='max-w-64'>
                {t("skins.randomizer.unavailable")}
              </TooltipContent>
            </Tooltip>
          ) : (
            <div className='truncate' title={mod.author}>
              <LibraryModAuthor mod={mod} />
            </div>
          ))
        }
        media={
          localThumbnail || coverImage ? (
            <NSFWBlur
              blurStrength={nsfwSettings.blurStrength}
              className='h-full w-full overflow-hidden'
              disableBlur={nsfwSettings.disableBlur}
              isNSFW={shouldBlur}
              onToggleVisibility={handleNSFWToggle}>
              {localThumbnail ? (
                <LocalModThumbnail mod={mod} />
              ) : (
                <img
                  alt={mod.name}
                  className='h-full w-full object-cover'
                  decoding='async'
                  loading='lazy'
                  src={coverImage}
                />
              )}
            </NSFWBlur>
          ) : (
            <div className='flex h-full w-full items-center justify-center text-muted-foreground text-sm'>
              {t("mods.noPreviewAvailable")}
            </div>
          )
        }
        title={mod.name}
      />
      {!details && (
        <LazyModOptionsDialog modName={mod.name} modOptions={modOptions} />
      )}
    </>
  );
};
