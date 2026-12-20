import { Shuffle, TriangleAlert } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import type { HeroListEntry } from "@/components/skins/types";

interface HeroSkinStatusValue {
  kind: "conflict" | "randomized" | "wearing" | "default";
  text: string;
}

export const useHeroSkinStatus = (
  entry: HeroListEntry,
): HeroSkinStatusValue => {
  const { t } = useTranslation();

  if (entry.conflicted) {
    return {
      kind: "conflict",
      text: t("skins.conflictCount", { count: entry.wearing.length }),
    };
  }
  if (entry.randomized) {
    return { kind: "randomized", text: t("skins.randomizer.listSubtitle") };
  }
  if (entry.wearing.length > 0) {
    return { kind: "wearing", text: entry.wearing.join(", ") };
  }
  return { kind: "default", text: t("skins.default") };
};

export const HeroSkinStatus = ({ kind, text }: HeroSkinStatusValue) => {
  if (kind === "conflict") {
    return (
      <span className='flex min-w-0 items-center gap-1 text-signal-poor'>
        <TriangleAlert className='h-3 w-3 shrink-0' />
        <span className='truncate'>{text}</span>
      </span>
    );
  }
  if (kind === "randomized") {
    return (
      <span className='flex min-w-0 items-center gap-1 text-secondary-foreground'>
        <Shuffle className='h-3 w-3 shrink-0' />
        <span className='truncate'>{text}</span>
      </span>
    );
  }
  return <span className='block truncate text-muted-foreground'>{text}</span>;
};
