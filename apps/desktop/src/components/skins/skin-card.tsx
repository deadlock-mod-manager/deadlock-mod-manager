import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NSFWBlur } from "@/components/mod-browsing/nsfw-blur";
import { LocalModThumbnail } from "@/components/mod-management/local-mod-thumbnail";
import { LazyModOptionsDialog } from "@/components/my-mods/library/lazy-mod-options-dialog";
import { LibraryModAuthor } from "@/components/my-mods/library-mod-author";
import { HeroModActionsMenu } from "@/components/skins/hero-mod-actions-menu";
import type {
  SkinCardActions,
  SkinCardState,
} from "@/components/skins/skin-card.types";
import { SkinCardShell } from "@/components/skins/skin-card-shell";
import { useModOptions } from "@/hooks/use-mod-options";
import { useNSFWBlur } from "@/hooks/use-nsfw-blur";
import { needsLocalThumbnail } from "@/lib/mods/local-preview-image";
import { getModCoverImage } from "@/lib/mods/mod-images";
import type { LocalMod } from "@/types/mods";

interface SkinCardProps extends SkinCardState, SkinCardActions {
  /** Replaces the author line, on cards that also leave out the file options. */
  details?: ReactNode;
  mod: LocalMod;
  hero: string;
  onRemove?: () => void;
  onDelete?: () => void;
}

export const SkinCard = ({
  mod,
  hero,
  onRemove,
  onDelete,
  details,
  ...card
}: SkinCardProps) => {
  const { t } = useTranslation();
  const { shouldBlur, handleNSFWToggle, nsfwSettings } = useNSFWBlur(mod);
  const modOptions = useModOptions(mod);
  const coverImage = getModCoverImage(mod);
  const localThumbnail = needsLocalThumbnail(mod);

  return (
    <>
      <SkinCardShell
        {...card}
        actions={
          onRemove &&
          onDelete && (
            <HeroModActionsMenu
              disabled={card.disabled}
              hero={hero}
              onDelete={onDelete}
              onManageFiles={
                // Only a skin that is on has this, and Shuffle keeps that secret.
                card.mode === "wear" && !details && modOptions.showButton
                  ? modOptions.open
                  : undefined
              }
              onRemove={onRemove}
            />
          )
        }
        description={
          details ?? (
            <div className='truncate' title={mod.author}>
              <LibraryModAuthor mod={mod} />
            </div>
          )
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
                  alt=''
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
