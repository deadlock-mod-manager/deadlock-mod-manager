import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@deadlock-mods/ui/components/card";
import { Switch } from "@deadlock-mods/ui/components/switch";
import { Check, Lock, Shuffle } from "@deadlock-mods/ui/icons";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

/** Wearing skins, or picking the ones the randomizer shuffles between. */
type SkinCardMode = "wear" | "pool";

export interface SkinCardState {
  mode: SkinCardMode;
  /** Installed now. False while the randomizer keeps the rolled skin a surprise. */
  isEquipped: boolean;
  inPool: boolean;
  /** False for a skin that cannot be put on at launch without a dialog. */
  canPool: boolean;
  /** A swap is running, so wearing has to wait. */
  disabled: boolean;
}

/** Overrides for screens that show more than "equipped". */
export interface SkinCardLook {
  /** Replaces the equipped badge in wear mode; null shows none. */
  badge?: ReactNode;
}

interface SkinCardShellProps extends SkinCardState, SkinCardLook {
  title: string;
  description: ReactNode;
  onWear: () => void;
  /** Without it the switch only mirrors the card's own wear state, so it is hidden from assistive tech. */
  onTakeOff?: () => void;
  /** Required in pool mode; a card that only wears can leave it out. */
  onTogglePool?: () => void;
  /** The image area. Badges sit on top of it. */
  media: ReactNode;
  /** Controls at the start of the footer, opposite the switch. */
  actions?: ReactNode;
}

/**
 * The frame both skin cards share, laid out like a library mod card. A click
 * wears the skin, or in pool mode ticks it in or out of the shuffle pool, so
 * the card is a button or a checkbox depending on the mode.
 */
export const SkinCardShell = ({
  mode,
  isEquipped,
  inPool,
  canPool,
  disabled,
  title,
  description,
  onWear,
  onTakeOff,
  onTogglePool,
  media,
  actions,
  badge,
}: SkinCardShellProps) => {
  const { t } = useTranslation();
  const pooling = mode === "pool";
  const wearOnly = !onTakeOff;
  const inert = pooling ? !canPool : disabled;
  const leftOut = pooling && !inPool;

  const activate = () => {
    if (inert) {
      return;
    }
    if (pooling) {
      onTogglePool?.();
    } else {
      onWear();
    }
  };

  return (
    <Card
      aria-checked={pooling ? inPool : undefined}
      aria-disabled={inert}
      aria-pressed={pooling ? undefined : isEquipped}
      className={cn(
        "flex h-full cursor-pointer flex-col transition-[border-color,background-color] ease-dmm-smooth",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        !pooling && "hover:border-primary/50",
        !pooling && isEquipped && "border-primary hover:border-primary",
        pooling &&
          inPool &&
          "border-secondary-foreground/60 bg-secondary-foreground/[0.07]",
        pooling && canPool && !inPool && "hover:border-secondary-foreground/40",
        inert && "cursor-default",
        !pooling && disabled && "opacity-60",
      )}
      onClick={activate}
      onKeyDown={(e) => {
        // Guard on the card itself so Enter on a nested control does not also
        // wear the skin.
        if (
          e.target === e.currentTarget &&
          (e.key === "Enter" || e.key === " ")
        ) {
          e.preventDefault();
          activate();
        }
      }}
      role={pooling ? "checkbox" : "button"}
      tabIndex={inert ? -1 : 0}>
      <div className='relative overflow-hidden rounded-t-xl'>
        <div
          className={cn(
            "aspect-[7/6] max-h-48 w-full bg-muted transition-[filter] ease-dmm-smooth",
            leftOut && "brightness-50 grayscale-[0.7]",
          )}>
          {media}
        </div>
        {pooling ? (
          <span
            aria-hidden='true'
            className={cn(
              "absolute top-2 left-2 z-10 flex size-[22px] items-center justify-center rounded-md",
              inPool
                ? "bg-secondary-foreground text-primary-foreground"
                : "bg-background/75 shadow-[inset_0_0_0_1.5px_hsl(var(--foreground)/0.4)]",
              !canPool &&
                "text-muted-foreground shadow-[inset_0_0_0_1.5px_hsl(var(--foreground)/0.15)]",
            )}>
            {inPool && <Check className='h-3.5 w-3.5' strokeWidth={3} />}
            {!canPool && <Lock className='h-3 w-3' />}
          </span>
        ) : badge !== undefined ? (
          badge
        ) : (
          <span
            className={cn(
              "absolute top-2 left-2 z-10 flex h-[22px] items-center gap-1 rounded-md bg-primary px-2 font-semibold text-[11px] text-primary-foreground transition-[translate,opacity,visibility] motion-reduce:translate-y-0",
              isEquipped
                ? "duration-300 ease-dmm-smooth"
                : "invisible -translate-y-8 opacity-0 duration-150 ease-in",
            )}>
            <Check className='h-3 w-3' strokeWidth={3} />
            {t("skins.equipped")}
          </span>
        )}
        {!pooling && inPool && (
          <span
            className='absolute right-2 bottom-2 z-10 flex size-[22px] items-center justify-center rounded-md bg-background/85 text-secondary-foreground'
            role='img'
            aria-label={t("skins.randomizer.poolMember")}
            title={t("skins.randomizer.poolMember")}>
            <Shuffle className='h-3 w-3' />
          </span>
        )}
      </div>
      <CardHeader
        className={cn(
          "space-y-1 px-3 py-3 pb-0 transition-opacity",
          leftOut && "opacity-60",
        )}>
        <CardTitle className='line-clamp-2 leading-tight' title={title}>
          {title}
        </CardTitle>
        <CardDescription className='min-w-0'>{description}</CardDescription>
      </CardHeader>
      <CardFooter className='mt-auto min-h-[3.75rem] justify-between gap-3 px-3 py-3 pt-2'>
        <div className='flex min-w-0 items-center gap-1'>{actions}</div>
        {!pooling && (
          <Switch
            aria-hidden={wearOnly || undefined}
            aria-label={t("skins.wearSkin", { name: title })}
            checked={isEquipped}
            disabled={disabled || (isEquipped && wearOnly)}
            tabIndex={wearOnly ? -1 : undefined}
            onCheckedChange={() => (isEquipped ? onTakeOff?.() : onWear())}
            onClick={(e) => e.stopPropagation()}
          />
        )}
      </CardFooter>
    </Card>
  );
};
