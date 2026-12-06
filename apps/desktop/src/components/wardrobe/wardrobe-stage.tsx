import type { ReactNode } from "react";
import type { WardrobeSkin } from "@/lib/squads/wardrobe";
import type { WardrobeLook } from "@/lib/squads/wardrobe.types";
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
}

/** The large preview of the hero's look. */
export const WardrobeStage = ({
  hero,
  selected,
  caption,
}: WardrobeStageProps) => (
  <section
    aria-label={hero}
    className='relative h-[400px] w-full shrink-0 overflow-hidden rounded-[14px] bg-muted shadow-[0_18px_40px_-20px_rgb(0_0_0/0.8)] md:w-[min(520px,48%)]'>
    <WardrobeStageLook hero={hero} key={hero} look={lookOf(selected)} />
    <div className='absolute inset-x-0 bottom-0 bg-[linear-gradient(180deg,rgb(11_10_9/0)_0%,rgb(11_10_9/0.95)_60%)] px-[18px] pt-10 pb-4'>
      {caption}
    </div>
  </section>
);
