import { useTranslation } from "react-i18next";
import type { WardrobeCard } from "@/lib/squads/wardrobe";
import { cn } from "@/lib/utils";

const TAG =
  "inline-flex h-[18px] items-center rounded px-1.5 font-semibold text-[10px]";

/** What the option is in game now, beside its name. */
export const WardrobeOptionNowTag = ({ card }: { card: WardrobeCard }) => {
  const { t } = useTranslation();
  if (card.installed) {
    return (
      <span className={cn(TAG, "bg-white/10 text-muted-foreground")}>
        {t("wardrobe.installed")}
      </span>
    );
  }
  if (!card.now || card.selected) return null;
  return (
    <span className={cn(TAG, "bg-white/10 text-foreground")}>
      {t("wardrobe.now")}
    </span>
  );
};
