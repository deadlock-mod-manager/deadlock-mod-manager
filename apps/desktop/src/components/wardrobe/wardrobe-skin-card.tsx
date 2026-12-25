import { Check, Clock } from "@deadlock-mods/ui/icons";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { DefaultSkinCard } from "@/components/skins/default-skin-card";
import { SkinCard } from "@/components/skins/skin-card";
import { ChooseSharedVariantButton } from "@/components/squads/choose-shared-variant-button";
import type {
  PickTiming,
  WardrobeCard,
  WardrobeMode,
} from "@/lib/squads/wardrobe";
import { cn } from "@/lib/utils";
import type { LocalMod } from "@/types/mods";
import type { SkinPicker } from "./use-skin-picker";

export const BADGE_KEYS = {
  nextMatch: "wardrobe.next",
  hideout: "wardrobe.inHideout",
  close: "wardrobe.atClose",
  later: "wardrobe.nextLater",
} satisfies Record<PickTiming, string>;

const CardBadge = ({
  card,
  mode,
  timing,
}: {
  card: WardrobeCard;
  mode: WardrobeMode;
  timing: PickTiming;
}) => {
  const { t } = useTranslation();
  // With the game closed a pick goes on right away, so nothing waits.
  if (card.next && mode !== "now") {
    return (
      <span
        className={cn(
          "absolute top-3 left-3 flex h-6 items-center gap-1 rounded-md px-2 font-semibold text-xs motion-safe:fade-in motion-safe:zoom-in-90 motion-safe:animate-in",
          timing === "close"
            ? "bg-amber-600 text-white dark:bg-amber-500 dark:text-black"
            : "bg-primary text-primary-foreground",
        )}>
        <Clock className='h-3 w-3' strokeWidth={3} />
        {t(BADGE_KEYS[timing])}
      </span>
    );
  }
  if (card.installed) {
    return (
      <span className='absolute top-3 left-3 flex h-6 items-center rounded-md bg-background/85 px-2 font-semibold text-xs text-muted-foreground'>
        {t("wardrobe.installed")}
      </span>
    );
  }
  if (!card.now) return null;
  return (
    <span
      className={cn(
        "absolute top-3 left-3 flex h-6 items-center gap-1 rounded-md px-2 font-semibold text-xs",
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
  picker: SkinPicker;
  mod: LocalMod | null;
  card: WardrobeCard;
  onRemove?: () => void;
  onDelete?: () => void;
  onView?: () => void;
  isViewed?: boolean;
}

export const WardrobeSkinCard = ({
  picker,
  card,
  mod,
  onRemove,
  onDelete,
  onView,
  isViewed,
}: WardrobeSkinCardProps) => {
  const { hero, mode, busy, timing, choose, sources } = picker;
  const queryClient = useQueryClient();
  const props = {
    hero,
    isEquipped: card.selected,
    inShuffle: false,
    block: null,
    disabled:
      mode === "view" ||
      busy ||
      sources.isPending ||
      card.availability !== "ready",
    onActivate: () => choose(card.remoteId),
    onView,
    isViewed,
    badge: <CardBadge card={card} mode={mode} timing={timing} />,
  };
  if (!mod) return <DefaultSkinCard {...props} mode='wear' />;
  return (
    <SkinCard
      {...props}
      mode='wear'
      mod={mod}
      onRemove={onRemove}
      onDelete={onDelete}
      details={
        <SkinAvailability
          card={card}
          gameClosed={mode === "now"}
          mod={mod}
          onVersionChosen={() => {
            void sources.refetch();
            void queryClient.invalidateQueries({
              queryKey: ["wardrobe-launch-only"],
            });
          }}
        />
      }
    />
  );
};

const SkinAvailability = ({
  card: { availability, unavailable },
  gameClosed,
  mod,
  onVersionChosen,
}: {
  card: WardrobeCard;
  gameClosed: boolean;
  mod: LocalMod;
  onVersionChosen: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <>
      <div
        className={
          availability === "unavailable"
            ? "text-amber-600 dark:text-amber-400"
            : "truncate"
        }>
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
    </>
  );
};
