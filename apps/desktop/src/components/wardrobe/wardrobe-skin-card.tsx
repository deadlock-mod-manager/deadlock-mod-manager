import { Check, Clock } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { NSFWBlur } from "@/components/mod-browsing/nsfw-blur";
import { DefaultSkinCard } from "@/components/skins/default-skin-card";
import { ChooseSharedVariantButton } from "@/components/squads/choose-shared-variant-button";
import {
  type SkinCardLook,
  SkinCardShell,
  type SkinCardState,
} from "@/components/skins/skin-card-shell";
import { useNSFWBlur } from "@/hooks/use-nsfw-blur";
import { getModCoverImage } from "@/lib/mods/mod-images";
import type {
  WardrobeCard,
  WardrobeMode,
  WardrobeSkin,
} from "@/lib/squads/wardrobe";
import { cn } from "@/lib/utils";

const MEDIA = "h-40";

const CardBadge = ({
  card,
  mode,
  waitsForClose,
}: {
  card: WardrobeCard;
  mode: WardrobeMode;
  waitsForClose: boolean;
}) => {
  const { t } = useTranslation();
  // With the game closed a pick goes on right away, so nothing waits.
  if (card.next && mode !== "now") {
    return (
      <span
        className={cn(
          "absolute top-2 left-2 z-10 flex h-[22px] items-center gap-1 rounded-md px-2 font-semibold text-[11px] motion-safe:fade-in motion-safe:zoom-in-90 motion-safe:animate-in",
          waitsForClose
            ? "bg-amber-600 text-white dark:bg-amber-500 dark:text-black"
            : "bg-primary text-primary-foreground",
        )}>
        <Clock className='h-3 w-3' strokeWidth={3} />
        {t(waitsForClose ? "wardrobe.atClose" : "wardrobe.next")}
      </span>
    );
  }
  if (card.installed) {
    return (
      <span className='absolute top-2 left-2 z-10 flex h-[22px] items-center rounded-md bg-background/85 px-2 font-semibold text-[11px] text-muted-foreground'>
        {t("wardrobe.installed")}
      </span>
    );
  }
  if (!card.now) return null;
  return (
    <span
      className={cn(
        "absolute top-2 left-2 z-10 flex h-[22px] items-center gap-1 rounded-md px-2 font-semibold text-[11px]",
        card.selected
          ? "bg-primary text-primary-foreground"
          : "bg-background/85 text-foreground",
      )}>
      <Check className='h-3 w-3' strokeWidth={3} />
      {t("wardrobe.now")}
    </span>
  );
};

interface WardrobeSkinCardProps {
  hero: string;
  /** Null is the default look. */
  mod: WardrobeSkin | null;
  card: WardrobeCard;
  mode: WardrobeMode;
  /** A pick for this hero is still going on. */
  busy: boolean;
  onPick: () => void;
  /** A version was chosen for a skin that needed one, so its files are checked again. */
  onVersionChosen: () => void;
  /** The pick will not show from the next match, only once the game closes. */
  waitsForClose: boolean;
}

type CardProps = SkinCardState & SkinCardLook & { onWear: () => void };

export const WardrobeSkinCard = ({
  hero,
  mod,
  card,
  mode,
  busy,
  onPick,
  onVersionChosen,
  waitsForClose,
}: WardrobeSkinCardProps) => {
  const state: CardProps = {
    mode: "wear",
    isEquipped: card.selected,
    inPool: false,
    canPool: false,
    disabled: mode === "view" || busy || card.availability !== "ready",
    // Picking the worn skin again still counts: it keeps a friend's skin off.
    onWear: onPick,
    badge: <CardBadge card={card} mode={mode} waitsForClose={waitsForClose} />,
    mediaClassName: MEDIA,
  };
  return mod ? (
    <OwnSkinCard
      {...state}
      availability={card.availability}
      gameClosed={mode === "now"}
      mod={mod}
      onVersionChosen={onVersionChosen}
      unavailable={card.unavailable}
    />
  ) : (
    <DefaultSkinCard {...state} hero={hero} />
  );
};

type OwnSkinCardProps = CardProps & {
  mod: WardrobeSkin;
  availability: WardrobeCard["availability"];
  unavailable: WardrobeCard["unavailable"];
  gameClosed: boolean;
  onVersionChosen: () => void;
};

const OwnSkinCard = ({
  mod,
  availability,
  unavailable,
  gameClosed,
  onVersionChosen,
  ...state
}: OwnSkinCardProps) => {
  const { t } = useTranslation();
  const { shouldBlur, handleNSFWToggle, nsfwSettings } = useNSFWBlur(mod);
  const coverImage = getModCoverImage(mod);

  return (
    <SkinCardShell
      {...state}
      media={
        coverImage ? (
          <NSFWBlur
            blurStrength={nsfwSettings.blurStrength}
            className='h-full w-full overflow-hidden'
            disableBlur={nsfwSettings.disableBlur}
            isNSFW={shouldBlur}
            onToggleVisibility={handleNSFWToggle}>
            <img
              alt={mod.name}
              className={cn(
                MEDIA,
                "w-full object-cover transition-transform duration-500 ease-dmm-smooth motion-safe:group-hover/skin:scale-[1.04]",
              )}
              decoding='async'
              loading='lazy'
              src={coverImage}
            />
          </NSFWBlur>
        ) : (
          <div className='flex h-full w-full items-center justify-center text-muted-foreground text-sm'>
            {t("mods.noPreviewAvailable")}
          </div>
        )
      }>
      <div className='min-w-0 flex-1'>
        <div className='truncate font-medium text-sm'>{mod.name}</div>
        <div
          className={cn(
            "text-xs",
            availability === "unavailable"
              ? "text-amber-600 dark:text-amber-400"
              : "truncate text-muted-foreground",
          )}>
          {unavailable?.reason === "chooseVersion"
            ? t("wardrobe.unavailable.chooseVersion", {
                count: unavailable.tree.files.length,
              })
            : unavailable?.reason === "criticalPaths"
              ? t(
                  gameClosed
                    ? "wardrobe.unavailable.criticalPathsNow"
                    : "wardrobe.unavailable.criticalPaths",
                )
              : availability === "unavailable"
                ? t("wardrobe.unavailable.missing")
                : availability === "checking"
                  ? t("wardrobe.checking")
                  : mod.author}
        </div>
        {unavailable?.reason === "chooseVersion" && (
          <ChooseSharedVariantButton
            label={t("wardrobe.unavailable.chooseVersionAction")}
            modName={mod.name}
            onChosen={onVersionChosen}
            remoteId={mod.remoteId}
            tree={unavailable.tree}
          />
        )}
      </div>
    </SkinCardShell>
  );
};
