import { useTranslation } from "react-i18next";
import { ChooseSharedVariantButton } from "@/components/squads/choose-shared-variant-button";
import type {
  WardrobeCard,
  WardrobeMode,
  WardrobeSkin,
} from "@/lib/squads/wardrobe";
import { cn } from "@/lib/utils";
import { WardrobeLookImage } from "./wardrobe-look-image";
import { WardrobeOptionNowTag } from "./wardrobe-option-now-tag";
import { WardrobeOptionState } from "./wardrobe-option-state";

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

/** One look to wear: a click wears it, even the one already worn, which keeps a friend's skin off. */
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
  const { t } = useTranslation();
  const disabled = mode === "view" || busy || card.availability !== "ready";
  const { unavailable } = card;
  const pick = () => {
    if (!disabled) onPick();
  };

  const detail = !mod
    ? t("skins.defaultDescription")
    : unavailable?.reason === "chooseVersion"
      ? t("wardrobe.unavailable.chooseVersion", {
          count: unavailable.tree.files.length,
        })
      : unavailable?.reason === "criticalPaths"
        ? t(
            mode === "now"
              ? "wardrobe.unavailable.criticalPathsNow"
              : "wardrobe.unavailable.criticalPaths",
          )
        : card.availability === "unavailable"
          ? t("wardrobe.unavailable.missing")
          : card.availability === "checking"
            ? t("wardrobe.checking")
            : mod.author;

  return (
    <div
      aria-disabled={disabled}
      aria-pressed={card.selected}
      className={cn(
        "group/option flex cursor-pointer items-center gap-3 rounded-xl border p-[7px] transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
        card.selected
          ? "border-primary bg-primary/[0.08]"
          : "bg-background hover:border-primary/50",
        disabled && "cursor-default hover:border-border",
      )}
      onClick={pick}
      onKeyDown={(event) => {
        // Only the row itself: Enter on the version button must not also wear it.
        if (
          event.target === event.currentTarget &&
          (event.key === "Enter" || event.key === " ")
        ) {
          event.preventDefault();
          pick();
        }
      }}
      role='button'
      tabIndex={disabled ? -1 : 0}>
      <div className='relative h-[68px] w-[120px] shrink-0 overflow-hidden rounded-lg bg-muted'>
        <WardrobeLookImage defaultArt='card' hero={hero} mod={mod} />
      </div>
      <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
        <div className='flex min-w-0 items-center gap-2'>
          <span className='truncate font-bold text-foreground text-sm leading-[18px]'>
            {mod?.name ?? t("skins.default")}
          </span>
          <WardrobeOptionNowTag card={card} />
        </div>
        <span
          className={cn(
            "text-xs leading-4",
            mod && card.availability === "unavailable"
              ? "text-amber-600 dark:text-amber-400"
              : "truncate text-muted-foreground",
          )}>
          {detail}
        </span>
        {mod && unavailable?.reason === "chooseVersion" && (
          <ChooseSharedVariantButton
            label={t("wardrobe.unavailable.chooseVersionAction")}
            modName={mod.name}
            onChosen={onVersionChosen}
            remoteId={mod.remoteId}
            tree={unavailable.tree}
          />
        )}
      </div>
      <WardrobeOptionState
        card={card}
        mode={mode}
        waitsForClose={waitsForClose}
      />
    </div>
  );
};
