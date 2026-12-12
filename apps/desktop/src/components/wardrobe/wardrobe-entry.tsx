import { normalizeHero } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowRight, Shirt } from "@deadlock-mods/ui/icons";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useGameRunning } from "@/hooks/use-mod-health";
import { heroSkinsPath } from "@/lib/hero-skins-path";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { usePersistedStore } from "@/lib/store";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";

/** Live can offer a quick pick for the last hero even before the next lobby exists. */
export const WardrobeEntry = ({ heroName }: { heroName?: string }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const enabled = usePersistedStore(nextMatchSkinsOn);
  const gameRunning = useGameRunning();
  const showWardrobe = useWardrobeDialog((s) => s.show);
  const openRef = useRef<HTMLButtonElement>(null);
  if (!gameRunning || !enabled) return null;
  const hero = normalizeHero(heroName);

  return (
    <section
      aria-labelledby='wardrobe-entry-title'
      className='relative flex flex-col items-start gap-4 overflow-hidden rounded-xl border bg-gradient-to-r from-primary/[0.12] via-card to-card p-4 sm:flex-row sm:items-center'>
      <div className='flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary'>
        <Shirt className='h-5 w-5' />
      </div>
      <div className='min-w-0 flex-1'>
        <h2 className='font-semibold' id='wardrobe-entry-title'>
          {t("skins.title")}
        </h2>
        <p className='text-muted-foreground text-sm'>
          {t("wardrobe.entry.ready")}
        </p>
      </div>
      <div className='flex shrink-0 flex-wrap gap-2'>
        {hero && (
          <Button
            onClick={() => showWardrobe(openRef.current ?? undefined, hero)}
            ref={openRef}>
            {t("wardrobe.entry.open", { hero })}
          </Button>
        )}
        <Button
          icon={<ArrowRight />}
          onClick={() => navigate(heroSkinsPath(hero))}
          variant={hero ? "outline" : "default"}>
          {t("wardrobe.manageSkins")}
        </Button>
      </div>
    </section>
  );
};
