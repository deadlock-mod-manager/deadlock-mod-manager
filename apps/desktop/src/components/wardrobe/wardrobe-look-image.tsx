import { useTranslation } from "react-i18next";
import { NSFWBlur } from "@/components/mod-browsing/nsfw-blur";
import { useHeroArt } from "@/hooks/use-hero-art";
import { useNSFWBlur } from "@/hooks/use-nsfw-blur";
import { heroCardImage } from "@/lib/foundry-default-skins";
import { getModCoverImage } from "@/lib/mods/mod-images";
import type { WardrobeSkin } from "@/lib/squads/wardrobe";
import { cn } from "@/lib/utils";

interface WardrobeLookImageProps {
  hero: string;
  /** Null is the hero's default look. */
  mod: WardrobeSkin | null;
  /** The default look as the wide splash art or the tall hero card. */
  defaultArt: "backdrop" | "card";
  className?: string;
}

/** One of the user's skins, or the hero's own art for the default look. */
export const WardrobeLookImage = ({
  hero,
  mod,
  defaultArt,
  className,
}: WardrobeLookImageProps) => {
  const { t } = useTranslation();
  const { portrait, backdrop } = useHeroArt(hero);
  const { shouldBlur, handleNSFWToggle, nsfwSettings } = useNSFWBlur(mod);
  const card = heroCardImage(hero) ?? portrait;
  const image = mod
    ? getModCoverImage(mod)
    : defaultArt === "card"
      ? card
      : (backdrop ?? card);

  if (!image) {
    return (
      <div
        className={cn(
          "flex h-full w-full items-center justify-center bg-muted text-muted-foreground text-xs",
          className,
        )}>
        {mod ? t("mods.noPreviewAvailable") : t("skins.default")}
      </div>
    );
  }
  return (
    <NSFWBlur
      blurStrength={nsfwSettings.blurStrength}
      className={cn("h-full w-full overflow-hidden", className)}
      disableBlur={nsfwSettings.disableBlur}
      isNSFW={shouldBlur}
      onToggleVisibility={handleNSFWToggle}>
      <img
        alt=''
        className={cn(
          "h-full w-full object-cover",
          !mod && defaultArt === "card" && "object-top",
        )}
        decoding='async'
        src={image}
      />
    </NSFWBlur>
  );
};
