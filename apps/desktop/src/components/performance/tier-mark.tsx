import type { ShownTier } from "@/lib/performance/scale";
import { cn } from "@/lib/utils";
import {
  BALANCED_PATH,
  POTATO_CELLS,
  PRETTY_PATH,
  SWEATY_CELLS,
} from "./tier-mark-art";

const SIZE = 480;

type Layer = { path: string; opacity: number };

const mosaic = (rows: readonly string[], gap: number): Layer[] => {
  const cell = SIZE / rows.length;
  const side = (cell - gap).toFixed(1);
  const layer = (level: string, opacity: number): Layer => ({
    opacity,
    path: rows
      .flatMap((row, y) =>
        [...row].map((value, x) =>
          value === level
            ? `M${(x * cell + gap / 2).toFixed(1)} ${(y * cell + gap / 2).toFixed(1)}h${side}v${side}h-${side}z`
            : "",
        ),
      )
      .join(""),
  });
  return [layer("3", 1), layer("2", 0.55), layer("1", 0.25)];
};

const TIER_LAYERS = {
  pretty: [{ path: PRETTY_PATH, opacity: 1 }],
  balanced: [{ path: BALANCED_PATH, opacity: 1 }],
  sweaty: mosaic(SWEATY_CELLS, 1.6),
  potato: mosaic(POTATO_CELLS, 3.4),
} satisfies Record<ShownTier, Layer[]>;

/**
 * The Deadlock logo with less detail the more a tier cuts. Takes the
 * surrounding text color. Below about 28px the cells blur, so use `TierIcon`.
 */
export const TierMark = ({
  tier,
  className,
}: {
  tier: ShownTier;
  className?: string;
}) => (
  <svg
    aria-hidden
    className={cn("shrink-0", className)}
    fill='currentColor'
    fillRule='evenodd'
    viewBox={`0 0 ${SIZE} ${SIZE}`}>
    {TIER_LAYERS[tier].map(({ path, opacity }) => (
      <path d={path} key={opacity} opacity={opacity} />
    ))}
  </svg>
);
