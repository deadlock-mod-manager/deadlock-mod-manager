import { useState } from "react";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { cn } from "@/lib/utils";
import type { WardrobeLook } from "@/lib/squads/wardrobe.types";
import { WardrobeLookImage } from "./wardrobe-look-image";

/**
 * A new pick settles in over the one it replaces and the frame glows once;
 * with reduced motion it just swaps.
 */
export const WardrobeStageLook = ({
  hero,
  look,
}: {
  hero: string;
  look: WardrobeLook;
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const [shown, setShown] = useState(look);
  const [leaving, setLeaving] = useState<WardrobeLook | null>(null);
  // Outlives `leaving`: the glow runs longer than the swap.
  const [landed, setLanded] = useState(false);
  if (shown.key !== look.key || shown.mod !== look.mod) {
    const animate = !reducedMotion && shown.key !== look.key;
    setLeaving(animate ? shown : null);
    setLanded(animate);
    setShown(look);
  }

  return (
    <div
      className={cn("absolute inset-0", landed && "party-chip-land")}
      key={shown.key}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) setLanded(false);
      }}>
      {leaving && (
        <div aria-hidden='true' className='absolute inset-0'>
          <WardrobeLookImage
            defaultArt='backdrop'
            hero={hero}
            mod={leaving.mod}
          />
        </div>
      )}
      <div
        className={cn("absolute inset-0", leaving && "wardrobe-swap-in")}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) setLeaving(null);
        }}>
        <WardrobeLookImage defaultArt='backdrop' hero={hero} mod={shown.mod} />
      </div>
    </div>
  );
};
