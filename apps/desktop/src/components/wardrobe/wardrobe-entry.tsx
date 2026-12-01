import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowRight, Shirt } from "@deadlock-mods/ui/icons";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useGameRunning } from "@/hooks/use-mod-health";
import { nextMatchSkinsOn } from "@/lib/squads/active-sync-server";
import { HOT_SWAP_TOGGLE_ID } from "@/lib/squads/hot-swap-toggle";
import { usePersistedStore } from "@/lib/store";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";

interface WardrobeEntryProps {
  /** Hides the entry unless the wardrobe can be used right now. */
  onlyWhenReady?: boolean;
}

/** The way into the wardrobe, or to the option it needs. */
export const WardrobeEntry = ({
  onlyWhenReady = false,
}: WardrobeEntryProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const enabled = usePersistedStore(nextMatchSkinsOn);
  const gameRunning = useGameRunning();
  const showWardrobe = useWardrobeDialog((s) => s.show);
  const openRef = useRef<HTMLButtonElement>(null);
  // With the game closed, picks go on right away and need no option.
  const state = !gameRunning ? "closed" : enabled ? "ready" : "off";
  if (onlyWhenReady && state !== "ready") return null;

  return (
    <section
      aria-labelledby='wardrobe-entry-title'
      className='relative flex flex-col items-start gap-4 overflow-hidden rounded-xl border bg-gradient-to-r from-primary/[0.12] via-card to-card p-4 sm:flex-row sm:items-center'>
      <div className='flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary'>
        <Shirt className='h-5 w-5' />
      </div>
      <div className='min-w-0 flex-1'>
        <h2 className='font-semibold' id='wardrobe-entry-title'>
          {t("wardrobe.title")}
        </h2>
        <p className='text-muted-foreground text-sm'>
          {t(`wardrobe.entry.${state}`)}
        </p>
      </div>
      {state === "off" ? (
        <Button
          onClick={() => navigate(`/squads#${HOT_SWAP_TOGGLE_ID}`)}
          variant='outline'>
          {t("wardrobe.off.action")}
        </Button>
      ) : (
        <Button
          icon={<ArrowRight />}
          onClick={() => showWardrobe(openRef.current ?? undefined)}
          ref={openRef}
          variant={state === "ready" ? "default" : "outline"}>
          {t("wardrobe.entry.open")}
        </Button>
      )}
    </section>
  );
};
