import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNSFWBlur } from "@/hooks/use-nsfw-blur";
import { usePersistedStore } from "@/lib/store";
import type { WardrobeSkin } from "@/lib/squads/wardrobe";
import type { WardrobeLook } from "@/lib/squads/wardrobe.types";
import { SkinModelPreview } from "./skin-look-preview";
import { WardrobeStageLook } from "./wardrobe-stage-look";

const lookOf = (mod: WardrobeSkin | null): WardrobeLook => ({
  key: mod?.remoteId ?? "default",
  mod,
});

interface WardrobeStageProps {
  hero: string;
  /** What the hero wears from the next match. */
  selected: WardrobeSkin | null;
  /** Who sees the look, over the bottom of the preview. */
  caption: ReactNode;
  /** A skin the pointer rests on, shown in place of the pick. */
  previewed: { skin: WardrobeSkin | null } | null;
}

/** The large preview of the hero's look: its 3D model when the setting is on, else its picture. */
export const WardrobeStage = ({
  hero,
  selected,
  caption,
  previewed,
}: WardrobeStageProps) => {
  const { t } = useTranslation();
  const shown = previewed ? previewed.skin : selected;
  const { shouldBlur: blurred, nsfwSettings } = useNSFWBlur(shown);
  // A blurred skin stays behind its blur: the model would show it uncovered.
  const show3d =
    usePersistedStore((state) => state.foundry3dPreviewEnabled) &&
    !(blurred && !nsfwSettings.disableBlur);
  const label = previewed ? (
    <p className='font-semibold text-sm'>
      <span className='text-muted-foreground'>{t("wardrobe.previewing")}</span>{" "}
      {previewed.skin?.name ?? t("skins.default")}
    </p>
  ) : (
    caption
  );

  if (show3d) {
    return (
      <section
        aria-label={hero}
        className='w-full shrink-0 overflow-hidden rounded-[14px] bg-muted shadow-[0_18px_40px_-20px_rgb(0_0_0/0.8)] md:sticky md:top-0 md:w-[min(520px,48%)]'>
        <div className='relative flex h-[400px] items-center justify-center bg-gradient-to-b from-muted/40 to-background'>
          <SkinModelPreview hero={hero} skin={shown} />
        </div>
        <div className='flex min-h-12 items-center border-t px-[18px] py-2.5'>
          {label}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label={hero}
      className='relative h-[400px] w-full shrink-0 overflow-hidden rounded-[14px] bg-muted shadow-[0_18px_40px_-20px_rgb(0_0_0/0.8)] md:sticky md:top-0 md:w-[min(520px,48%)]'>
      <WardrobeStageLook hero={hero} key={hero} look={lookOf(shown)} />
      <div className='absolute inset-x-0 bottom-0 bg-[linear-gradient(180deg,rgb(11_10_9/0)_0%,rgb(11_10_9/0.95)_60%)] px-[18px] pt-10 pb-4'>
        {label}
      </div>
    </section>
  );
};
