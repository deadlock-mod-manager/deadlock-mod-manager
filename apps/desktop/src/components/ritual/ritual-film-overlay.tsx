import { Button } from "@deadlock-mods/ui/components/button";
import type { RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { FilmClock } from "@/lib/ritual/ritual-clock";
import type { RitualHeroLook } from "@/lib/ritual/story";
import type { RitualFormat } from "@/lib/ritual/story-export";
import {
  RitualClockContext,
  RitualFormatContext,
  RitualHeroLookContext,
} from "./ritual-motion";
import { RitualStoryPage } from "./ritual-story-page";
import type { StoryPage } from "./ritual-story-pages";

/** The page being filmed, shown over the app while it is, with the progress and a way out. */
export const RitualFilmOverlay = ({
  pages,
  filming,
  filmNode,
  format,
  heroLook,
  label,
  onCancel,
}: {
  pages: StoryPage[];
  filming: { index: number; clock: FilmClock };
  filmNode: RefObject<HTMLDivElement | null>;
  format: RitualFormat;
  heroLook: RitualHeroLook;
  label: string;
  onCancel: () => void;
}) => {
  const { t } = useTranslation();
  const entry = pages[filming.index];
  return createPortal(
    <div className='fixed inset-0 z-[1000] flex items-center justify-center bg-[oklch(0.1_0.01_60/0.92)]'>
      <RitualFormatContext.Provider value={format}>
        <RitualHeroLookContext.Provider value={heroLook}>
          <RitualClockContext.Provider value={filming.clock}>
            <div
              aria-hidden
              className='pointer-events-none shrink-0'
              key={filming.index}
              ref={filmNode}>
              {entry && (
                <RitualStoryPage
                  active
                  count={pages.length}
                  entry={entry}
                  index={filming.index}
                />
              )}
            </div>
          </RitualClockContext.Provider>
        </RitualHeroLookContext.Provider>
      </RitualFormatContext.Provider>
      <div className='absolute top-4 right-4 flex max-w-xs flex-col items-end gap-2 text-sm'>
        <div className='flex items-center gap-3'>
          <span aria-live='polite'>{label}</span>
          <Button onClick={onCancel} size='sm' variant='outline'>
            {t("ritual.story.cancel")}
          </Button>
        </div>
        <p className='text-right text-muted-foreground text-xs'>
          {t("ritual.story.filmingNote")}
        </p>
      </div>
    </div>,
    document.body,
  );
};
