import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { measureTurnPoint, resolveTurn, TURN_MS } from "@/lib/ritual/page-turn";
import {
  PAGE_MS,
  type RitualHeroLook,
  type RitualStory,
  turnPage,
} from "@/lib/ritual/story";
import { PAGE_SIZE, type RitualFormat } from "@/lib/ritual/story-export";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { RitualWarmup } from "./hero-stage";
import { RitualExportPages } from "./ritual-export-pages";
import { RitualFilmOverlay } from "./ritual-film-overlay";
import { RitualKeepPanel } from "./ritual-keep-panel";
import { RitualFormatContext, RitualHeroLookContext } from "./ritual-motion";
import { RITUAL_TONES } from "./ritual-page";
import { RitualPreload } from "./ritual-preload";
import { RitualRecordIntro } from "./ritual-record-intro";
import { RitualStoryControls } from "./ritual-story-controls";
import { modelHeroes, storyPages } from "./ritual-story-pages";
import { RitualTurningStage, type Turning } from "./ritual-turning-stage";
import { useFitZoom } from "./use-fit-zoom";
import { useRitualSaves } from "./use-ritual-saves";

/** Black before the first page, so the user's recorder doesn't catch the click on Start. */
const RECORD_LEAD_MS = 1000;
/** Room the keep panel needs under the story once it steps back on the last page. */
const KEEP_PANEL_PX = 170;
/** In a very small window the panel overlaps the ticket rather than flipping or collapsing it. */
const MIN_KEEP_SCALE = 0.5;

/** The Ritual as a story: one page at a time, turned by click, arrow keys or on its own. */
export const RitualStoryPlayer = ({ story }: { story: RitualStory }) => {
  const reducedMotion = usePrefersReducedMotion();
  const [format, setFormat] = useState<RitualFormat>("wide");
  const enabled3d = usePersistedStore((state) => state.foundry3dPreviewEnabled);
  const [chosenLook, setHeroLook] = useState<RitualHeroLook>("portrait");
  const heroLook = enabled3d ? chosenLook : "portrait";
  /** Playing full screen for the user's own screen recorder, from its instructions to its end. */
  const [recording, setRecording] = useState<
    "intro" | "lead" | "playing" | null
  >(null);
  // Read after an await, where the render's own value would be stale.
  const recordingNow = useRef(recording);
  recordingNow.current = recording;
  // Bumped each time the intro opens, so a Start from an earlier intro can't advance a new one.
  const recordSession = useRef(0);
  const stageFormat = recording ? format : "wide";
  const zoom = useFitZoom(stageFormat, recording !== null);
  const pages = useMemo(() => storyPages(story), [story]);
  const warmHeroes = useMemo(() => modelHeroes(story), [story]);
  const [index, setIndex] = useState(0);
  const [turning, setTurning] = useState<Turning | null>(null);
  const [shownPages, setShownPages] = useState(pages);
  if (shownPages !== pages) {
    const kept = pages.findIndex((entry) => entry.id === shownPages[index]?.id);
    setShownPages(pages);
    setIndex(
      kept === -1 ? Math.max(0, Math.min(index, pages.length - 1)) : kept,
    );
    setTurning(null);
  }
  const pageNodes = useRef(new Map<number, HTMLDivElement>());
  const [hovered, setHovered] = useState(false);
  const saves = useRitualSaves({
    story,
    pages,
    heroes: warmHeroes,
    format,
    heroLook,
  });
  const page = pages[index];
  const last = index === pages.length - 1;
  const ending = last && recording === null;
  const keepScale = Math.max(
    MIN_KEEP_SCALE,
    Math.min(0.85, 1 - KEEP_PANEL_PX / (PAGE_SIZE[stageFormat].height * zoom)),
  );

  const turn = (step: number) => {
    const next = turnPage(index, pages.length, step);
    if (next === index) return;
    setTurning(reducedMotion ? null : { from: index, turn: null });
    setIndex(next);
  };

  // Measured once both pages are laid out, before the turn is painted.
  useLayoutEffect(() => {
    if (!turning || turning.turn) return;
    const from = pages[turning.from];
    if (!from || !page) return;
    setTurning({
      from: turning.from,
      turn: resolveTurn({
        fromId: from.id,
        toId: page.id,
        format: stageFormat,
        wash: RITUAL_TONES[page.tone],
        fromAnchor: measureTurnPoint(
          pageNodes.current.get(turning.from) ?? null,
          "anchor",
        ),
        to: pageNodes.current.get(index) ?? null,
      }),
    });
  }, [turning, index]);
  useEffect(() => {
    if (!turning?.turn) return;
    const timer = window.setTimeout(() => setTurning(null), TURN_MS + 50);
    return () => window.clearTimeout(timer);
  }, [turning]);

  const paused = recording
    ? recording !== "playing" || last
    : hovered ||
      reducedMotion ||
      last ||
      saves.exporting !== null ||
      saves.filming !== null;
  // `index` re-arms the timer on every page turn.
  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => turn(1), PAGE_MS);
    return () => window.clearTimeout(timer);
  }, [paused, index, pages.length]);

  useEffect(() => {
    if (recording === "lead") {
      const timer = window.setTimeout(
        () => setRecording("playing"),
        RECORD_LEAD_MS,
      );
      return () => window.clearTimeout(timer);
    }
    if (recording === "playing" && last) {
      const timer = window.setTimeout(() => setRecording(null), PAGE_MS);
      return () => window.clearTimeout(timer);
    }
  }, [recording, last]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (recording) setRecording(null);
        saves.stopFilming();
      }
      // A focused menu or toggle group already used the arrow key; a vertical
      // menu leaves left and right unhandled, so those stay inside it too.
      if (event.defaultPrevented) return;
      if (
        event.target instanceof Element &&
        event.target.closest('[role="menu"]')
      )
        return;
      // Pages turn on screen only, never under a save or the record intro.
      if (saves.busy || recording === "intro" || recording === "lead") return;
      if (event.key === "ArrowRight") turn(1);
      if (event.key === "ArrowLeft") turn(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!page) return null;

  const stage = (
    <RitualFormatContext.Provider value={stageFormat}>
      <RitualHeroLookContext.Provider value={recording ? heroLook : null}>
        <RitualTurningStage
          index={index}
          onTurn={turn}
          pageNodes={pageNodes}
          pages={pages}
          recording={recording !== null}
          turning={turning}
          zoom={zoom}
        />
      </RitualHeroLookContext.Provider>
    </RitualFormatContext.Provider>
  );

  return (
    <div className='flex flex-col items-center gap-4'>
      <RitualWarmup heroes={warmHeroes} look={heroLook} story={story} />
      <RitualPreload story={story} />
      {recording ? (
        createPortal(
          <div className='fixed inset-0 z-[1000] flex cursor-none items-center justify-center bg-[oklch(0.08_0.01_60)]'>
            {recording === "intro" ? (
              <div className='cursor-auto'>
                <RitualRecordIntro
                  onCancel={() => setRecording(null)}
                  onStart={async () => {
                    const session = recordSession.current;
                    // A still that lands mid-recording would pop in on camera.
                    await saves.prepareRenders();
                    if (
                      recordSession.current !== session ||
                      recordingNow.current !== "intro"
                    )
                      return;
                    setHovered(false);
                    setTurning(null);
                    setIndex(0);
                    setRecording("lead");
                  }}
                />
              </div>
            ) : (
              recording === "playing" && stage
            )}
          </div>,
          document.body,
        )
      ) : (
        <div
          className='group/story relative'
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}>
          <div
            className={cn(
              "relative origin-top transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
              ending && "delay-[1800ms]",
            )}
            style={ending ? { transform: `scale(${keepScale})` } : undefined}>
            {stage}
            <RitualStoryControls
              count={pages.length}
              index={index}
              onSavePage={() => saves.savePage.mutate(index)}
              onTurn={turn}
              saving={saves.busy}
            />
          </div>
          <div
            className={cn(
              "absolute inset-x-0 bottom-0 flex justify-center transition-[opacity,translate] duration-500 motion-reduce:transition-none",
              ending
                ? "opacity-100 delay-[2000ms]"
                : "pointer-events-none translate-y-3 opacity-0",
            )}
            inert={!ending}>
            <RitualKeepPanel
              busy={saves.busy}
              filmingLabel={saves.filmingLabel}
              filmingPending={saves.saveVideo.isPending}
              onCancelFilm={saves.stopFilming}
              onFilm={(kind) => saves.saveVideo.mutate(kind)}
              onRecord={() => {
                recordSession.current += 1;
                setRecording("intro");
              }}
              onReplay={() => turn(-index)}
              onSaveAll={() => saves.saveAll.mutate()}
              settings={{
                enabled3d,
                format,
                heroLook,
                onFormatChange: setFormat,
                onHeroLookChange: setHeroLook,
              }}
            />
          </div>
        </div>
      )}

      {saves.filming && (
        <RitualFilmOverlay
          filmNode={saves.filmNode}
          filming={saves.filming}
          format={format}
          heroLook={heroLook}
          label={saves.filmingLabel}
          onCancel={saves.stopFilming}
          pages={saves.filming.pages}
        />
      )}
      {saves.exporting && (
        <RitualExportPages
          exportNodes={saves.exportNodes}
          format={format}
          heroLook={heroLook}
          indices={saves.exporting.indices}
          pages={saves.exporting.pages}
        />
      )}
    </div>
  );
};
