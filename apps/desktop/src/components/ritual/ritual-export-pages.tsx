import type { RefObject } from "react";
import type { RitualHeroLook } from "@/lib/ritual/story";
import type { RitualFormat } from "@/lib/ritual/story-export";
import {
  RitualFormatContext,
  RitualHeroLookContext,
  RitualStatic,
} from "./ritual-motion";
import { RitualStoryPage } from "./ritual-story-page";
import type { StoryPage } from "./ritual-story-pages";

/** The pages being saved, laid out off screen in their finished state for picturing. */
export const RitualExportPages = ({
  pages,
  indices,
  exportNodes,
  format,
  heroLook,
}: {
  pages: StoryPage[];
  indices: number[];
  exportNodes: RefObject<Map<number, HTMLDivElement>>;
  format: RitualFormat;
  heroLook: RitualHeroLook;
}) => (
  <RitualFormatContext.Provider value={format}>
    <RitualHeroLookContext.Provider value={heroLook}>
      <RitualStatic.Provider value>
        <div
          aria-hidden
          className='ritual-static pointer-events-none fixed top-0 left-[-20000px] flex'>
          {indices.map((at) => {
            const entry = pages[at];
            if (!entry) return null;
            return (
              <div
                key={entry.id}
                ref={(node) => {
                  if (node) exportNodes.current.set(at, node);
                  else exportNodes.current.delete(at);
                }}>
                <RitualStoryPage
                  active={false}
                  count={pages.length}
                  entry={entry}
                  index={at}
                />
              </div>
            );
          })}
        </div>
      </RitualStatic.Provider>
    </RitualHeroLookContext.Provider>
  </RitualFormatContext.Provider>
);
