import { Button } from "@deadlock-mods/ui/components/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { Check, Lock, Rotate3d } from "@deadlock-mods/ui/icons";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import type {
  SkinCardActions,
  SkinCardState,
} from "@/components/skins/skin-card.types";
import { cn } from "@/lib/utils";

interface SkinCardShellProps extends SkinCardState, SkinCardActions {
  title: string;
  description: ReactNode;
  /** The image area. */
  media: ReactNode;
  /** Buttons after the 3D one. */
  actions?: ReactNode;
}

/**
 * A click anywhere on the card wears the skin, or ticks it in Shuffle. That
 * button lies under the content, which lets clicks through except on its own
 * buttons, so none is nested in another.
 */
export const SkinCardShell = ({
  mode,
  isEquipped,
  inShuffle,
  block,
  paused = false,
  disabled,
  title,
  description,
  onActivate,
  onView,
  isViewed = false,
  badge,
  media,
  actions,
}: SkinCardShellProps) => {
  const { t } = useTranslation();
  const descriptionId = useId();
  const shuffling = mode === "shuffle";
  const locked = shuffling && block !== null;
  const inert = disabled || locked;
  const highlighted = shuffling ? inShuffle : isEquipped;

  return (
    <article
      className={cn(
        "group/card relative flex min-w-0 flex-col gap-2",
        disabled && "opacity-60",
      )}>
      <button
        aria-checked={shuffling ? inShuffle : undefined}
        aria-describedby={descriptionId}
        aria-disabled={inert || undefined}
        aria-label={title}
        aria-pressed={shuffling ? undefined : isEquipped}
        className={cn(
          "peer absolute inset-0 rounded-xl outline-none",
          inert && "cursor-default",
        )}
        onClick={() => {
          if (!inert) onActivate();
        }}
        role={shuffling ? "checkbox" : undefined}
        title={title}
        type='button'
      />
      <div
        className={cn(
          "pointer-events-none relative aspect-video overflow-hidden rounded-xl bg-muted [&_button]:pointer-events-auto",
          "ring-2 ring-transparent ring-inset transition-shadow ease-dmm-smooth",
          "peer-focus-visible:outline-[3px] peer-focus-visible:outline-foreground peer-focus-visible:outline-offset-2",
        )}>
        <div
          className={cn(
            "h-full w-full transition-opacity ease-dmm-smooth",
            shuffling && !inShuffle && "opacity-40",
          )}>
          {media}
        </div>
        <div
          className={cn(
            "absolute inset-0 rounded-xl border-2 border-transparent transition-colors ease-dmm-smooth",
            highlighted
              ? shuffling
                ? paused
                  ? "border-muted-foreground"
                  : "border-secondary-foreground"
                : "border-primary"
              : !inert && "group-hover/card:border-muted-foreground/60",
          )}
        />
        {shuffling ? (
          <span
            className={cn(
              "absolute top-3 left-3 flex size-6 items-center justify-center rounded-md",
              inShuffle
                ? paused
                  ? "bg-muted-foreground text-background"
                  : "bg-secondary-foreground text-primary-foreground"
                : "bg-background/80 text-foreground",
              !inShuffle && !locked && "border-[1.5px] border-muted-foreground",
            )}>
            {inShuffle && <Check className='size-4' strokeWidth={3} />}
            {locked && <Lock className='size-3.5' />}
          </span>
        ) : badge !== undefined ? (
          badge
        ) : (
          <span
            className={cn(
              "absolute top-3 left-3 flex h-6 items-center gap-1 rounded-md bg-primary px-2 font-semibold text-primary-foreground text-xs transition-[translate,opacity,visibility] motion-reduce:translate-y-0",
              isEquipped
                ? "duration-300 ease-dmm-smooth"
                : "invisible -translate-y-8 opacity-0 duration-150 ease-in",
            )}>
            <Check className='size-3' strokeWidth={3} />
            {t("skins.equipped")}
          </span>
        )}
      </div>
      <div className='pointer-events-none relative flex items-start pl-0.5 [&_button]:pointer-events-auto'>
        <div className='min-w-0 flex-1 pt-1 pr-2'>
          <h3
            className={cn(
              "line-clamp-2 font-semibold text-sm leading-tight",
              shuffling && !inShuffle && !locked && "text-muted-foreground",
            )}>
            {title}
          </h3>
          <div
            className='mt-0.5 text-muted-foreground text-xs'
            id={descriptionId}>
            {description}
          </div>
        </div>
        {onView && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                aria-label={t("skins.preview.open", { skin: title })}
                aria-pressed={isViewed}
                className={cn(
                  "size-7 text-muted-foreground",
                  isViewed && "text-primary",
                )}
                onClick={onView}
                size='icon'
                variant='ghost'>
                <Rotate3d className='size-4' />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("skins.preview.title")}</TooltipContent>
          </Tooltip>
        )}
        {actions}
      </div>
    </article>
  );
};
