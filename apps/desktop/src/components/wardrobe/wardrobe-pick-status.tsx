import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
} from "@deadlock-mods/ui/icons";
import type { TFunction } from "i18next";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { type PickStatus, pickIconsKey } from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const ICONS = {
  applying: <Loader2 className='h-3.5 w-3.5 animate-spin' />,
  applied: <CheckCircle2 className='h-3.5 w-3.5' />,
  notApplied: <AlertTriangle className='h-3.5 w-3.5' />,
  gameStarted: <AlertTriangle className='h-3.5 w-3.5' />,
  preparing: <Loader2 className='h-3.5 w-3.5 animate-spin' />,
  ready: <CheckCircle2 className='h-3.5 w-3.5' />,
  readyHideoutLater: <CheckCircle2 className='h-3.5 w-3.5' />,
  inMatch: <Clock className='h-3.5 w-3.5' />,
  paused: <Clock className='h-3.5 w-3.5' />,
  pausedNoLog: <AlertTriangle className='h-3.5 w-3.5' />,
  pausedMember: <Clock className='h-3.5 w-3.5' />,
  waitsForClose: <Clock className='h-3.5 w-3.5' />,
  refused: <AlertTriangle className='h-3.5 w-3.5' />,
  failed: <AlertTriangle className='h-3.5 w-3.5' />,
  live: <CheckCircle2 className='h-3.5 w-3.5' />,
} satisfies Record<PickStatus["kind"], ReactNode>;

export const pickStatusText = (t: TFunction, status: PickStatus) =>
  status.kind === "refused"
    ? t(`squadStatus.events.hotSwapRefused.${status.reason}`)
    : t(`wardrobe.status.${status.kind}`);

/** A pick put on with the game closed has no game session to outlive. */
const PUT_ON_NOW: ReadonlySet<PickStatus["kind"]> = new Set([
  "applying",
  "applied",
  "notApplied",
  "gameStarted",
]);

/** Where a pick stands, that it outlives the game session, and when its model and icons show. */
export const WardrobePickStatus = ({
  status,
  iconHudLoaded,
  inline,
}: {
  status: PickStatus;
  iconHudLoaded: boolean;
  inline: boolean;
}) => {
  const { t } = useTranslation();
  const nativeCards = usePersistedStore(
    (state) => state.squadsNativeCards && nextMatchSkinsOn(state),
  );
  const text = pickStatusText(t, status);

  return (
    <div className='flex flex-col gap-0.5 text-xs'>
      <p
        className={cn(
          "flex items-center gap-1.5 font-medium",
          (status.kind === "ready" ||
            status.kind === "readyHideoutLater" ||
            status.kind === "applied" ||
            status.kind === "live") &&
            "text-primary",
          (status.kind === "refused" ||
            status.kind === "gameStarted" ||
            status.kind === "pausedNoLog") &&
            "text-amber-600 dark:text-amber-400",
          (status.kind === "failed" || status.kind === "notApplied") &&
            "text-destructive",
          (status.kind === "applying" ||
            status.kind === "preparing" ||
            status.kind === "inMatch" ||
            status.kind === "paused" ||
            status.kind === "pausedMember" ||
            status.kind === "waitsForClose") &&
            "text-foreground/80",
        )}>
        <span className='shrink-0'>{ICONS[status.kind]}</span>
        {text}
      </p>
      {!PUT_ON_NOW.has(status.kind) && (
        <>
          {!inline && (
            <p className='pl-5 text-muted-foreground'>
              {t("wardrobe.status.keeps")}
            </p>
          )}
          {(!inline ||
            status.kind === "ready" ||
            status.kind === "readyHideoutLater") && (
            <p className='pl-5 text-muted-foreground'>
              {t(pickIconsKey(status.kind, iconHudLoaded, nativeCards))}
            </p>
          )}
        </>
      )}
    </div>
  );
};
