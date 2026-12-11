import { RuntimeError } from "@deadlock-mods/common/client-errors";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { type Query, useMutation, useQueryClient } from "@tanstack/react-query";
import { join } from "@tauri-apps/api/path";
import { open, save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { useActiveProfileFolder } from "@/hooks/use-mod-health";
import type { DeadlockHero } from "@/lib/deadlock-api";
import logger from "@/lib/logger";
import {
  measureTurnPoint,
  type PageTurn,
  resolveTurn,
  type TurnPoint,
} from "@/lib/ritual/page-turn";
import { createFilmClock, type FilmClock } from "@/lib/ritual/ritual-clock";
import type { RitualHeroLook, RitualStory } from "@/lib/ritual/story";
import {
  canvasToPng,
  type RitualFormat,
  renderPage,
} from "@/lib/ritual/story-export";
import {
  type FilmReel,
  filmPage,
  filmStill,
  prepareFilm,
} from "@/lib/ritual/story-film";
import { usePersistedStore } from "@/lib/store";
import { prepareHeroRenders } from "./hero-stage";
import { RITUAL_TONES } from "./ritual-page";
import type { StoryPage } from "./ritual-story-pages";
import type { RitualVideoKind } from "./ritual-video-menu";

const EXPORT_DATA_WAIT_MS = 10_000;

const pickSavePath = (name: string, extension: string) =>
  save({
    defaultPath: `${name}.${extension}`,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });

const writeBlob = async (path: string, blob: Blob, signal?: AbortSignal) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  signal?.throwIfAborted();
  await writeFile(path, bytes);
};

/** Stops waiting on `work` once `signal` aborts; the work itself carries on. */
const untilAborted = <T>(work: Promise<T>, signal?: AbortSignal) => {
  if (!signal) return work;
  const settled = new AbortController();
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      signal.throwIfAborted();
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
        signal: settled.signal,
      });
    }),
  ]).finally(() => settled.abort());
};

const saveBlob = async (blob: Blob, name: string, extension: string) => {
  const path = await pickSavePath(name, extension);
  if (!path) return false;
  await writeBlob(path, blob);
  return true;
};

const isDetailsOf =
  (matchIds: number[]) =>
  ({ queryKey: [scope, key] }: Query) =>
    scope === "stats" &&
    matchIds.some((id) => String(key).startsWith(`match:${id}:`));

const nextFrame = () =>
  new Promise((resolve) => requestAnimationFrame(resolve));

const imagesLoaded = (node: HTMLElement) =>
  Promise.all(
    [...node.querySelectorAll("img")].map((image) =>
      image.decode().catch(() => undefined),
    ),
  );

type Pictured = {
  pageIndex: number;
  canvas: HTMLCanvasElement;
  turn: PageTurn | null;
};
type TurnFrom = { id: string; anchor: TurnPoint | null };

/**
 * Saving the story: one page or every page as images, or the whole story as
 * a video. Pages are laid out off screen for it (`exporting`, `filming`),
 * in `format` and with the hero as `heroLook` chose.
 */
export const useRitualSaves = ({
  story,
  pages,
  heroes,
  format,
  heroLook,
}: {
  story: RitualStory;
  pages: StoryPage[];
  /** The heroes the story shows in 3D, rendered before a save pictures them. */
  heroes: DeadlockHero[];
  format: RitualFormat;
  heroLook: RitualHeroLook;
}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const profileFolder = useActiveProfileFolder();
  const enabled3d = usePersistedStore((state) => state.foundry3dPreviewEnabled);
  const [exporting, setExporting] = useState<{
    indices: number[];
    pages: StoryPage[];
  } | null>(null);
  const exportNodes = useRef(new Map<number, HTMLDivElement>());
  const [filming, setFilming] = useState<{
    index: number;
    clock: FilmClock;
    pages: StoryPage[];
  } | null>(null);
  const filmNode = useRef<HTMLDivElement>(null);
  /** Percent filmed, or null while the reel is encoded. */
  const [filmed, setFilmed] = useState<number | null>(null);
  const stopFilm = useRef<AbortController | null>(null);
  // Whole percents: a render per frame would redraw the player behind the film.
  const showFilmed = (share: number) => setFilmed(Math.floor(share * 100));

  // The two match pages' details, the only data a page fetches as it mounts.
  const storyMatchDetails = isDetailsOf(
    [
      story.ritual.biggestPush?.match.match_id,
      story.moments.mostKills?.match_id,
    ].filter((id) => id !== undefined),
  );

  const prepareRenders = () =>
    prepareHeroRenders(
      queryClient,
      story,
      heroes,
      heroLook,
      enabled3d,
      profileFolder,
    );

  const turnInto = (
    previous: TurnFrom | null,
    entry: StoryPage,
    node: HTMLElement,
  ) =>
    previous &&
    resolveTurn({
      fromId: previous.id,
      toId: entry.id,
      format,
      wash: RITUAL_TONES[entry.tone],
      fromAnchor: previous.anchor,
      to: node,
    });

  // The match pages fetch their details on mount; picture them once those have
  // landed, or after a while with whatever they have, so a stuck request never hangs the export.
  const settleMounted = async (signal?: AbortSignal) => {
    await nextFrame();
    const deadline = performance.now() + EXPORT_DATA_WAIT_MS;
    while (
      queryClient.isFetching({ predicate: storyMatchDetails }) > 0 &&
      performance.now() < deadline
    ) {
      signal?.throwIfAborted();
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    signal?.throwIfAborted();
    await nextFrame();
  };

  /**
   * Lays the pages out off screen in their finished state and pictures them,
   * each with the turn into it from the page pictured before.
   */
  const picture = async (indices: number[], signal?: AbortSignal) => {
    await untilAborted(prepareRenders(), signal);
    flushSync(() => setExporting({ indices, pages }));
    try {
      await settleMounted(signal);
      const pictured: Pictured[] = [];
      let previous: TurnFrom | null = null;
      for (const pageIndex of indices) {
        signal?.throwIfAborted();
        const node = exportNodes.current.get(pageIndex);
        const entry = pages[pageIndex];
        if (!node || !entry) continue;
        await imagesLoaded(node);
        pictured.push({
          pageIndex,
          canvas: await renderPage(node, format),
          turn: turnInto(previous, entry, node),
        });
        previous = { id: entry.id, anchor: measureTurnPoint(node, "anchor") };
      }
      return pictured;
    } finally {
      setExporting(null);
    }
  };
  const everyPage = () => pages.map((_, pageIndex) => pageIndex);

  // The saves skip the global error handler for their own toast, so they log here.
  const saveFailed = (operation: string) => (error: Error) => {
    if (error.name === "AbortError") return;
    logger
      .withError(error)
      .withMetadata({ operation })
      .error("Ritual save failed");
    toast.error(t("ritual.story.saveFailed"));
  };

  const savePage = useMutation({
    mutationFn: async (index: number) => {
      const [pictured] = await picture([index]);
      const blob = pictured && (await canvasToPng(pictured.canvas));
      if (!blob) return false;
      return saveBlob(blob, `the-ritual-${pages[index]?.id ?? index}`, "png");
    },
    onSuccess: (saved) => saved && toast.success(t("ritual.story.savedPage")),
    onError: saveFailed("savePage"),
    meta: { skipGlobalErrorHandler: true },
  });
  const saveAll = useMutation({
    mutationFn: async () => {
      const folder = await open({ directory: true });
      if (!folder) return 0;
      const pictured = await picture(everyPage());
      let saved = 0;
      for (const { pageIndex, canvas } of pictured) {
        const blob = await canvasToPng(canvas);
        if (!blob) continue;
        const number = String(pageIndex + 1).padStart(2, "0");
        await writeBlob(
          await join(
            folder,
            `the-ritual-${number}-${pages[pageIndex]?.id ?? pageIndex}.png`,
          ),
          blob,
        );
        saved++;
      }
      return saved;
    },
    onSuccess: (count) =>
      count > 0 && toast.success(t("ritual.story.savedAll", { count })),
    onError: saveFailed("saveAll"),
    meta: { skipGlobalErrorHandler: true },
  });

  /** Plays each page off screen on a stepped clock and films its entrance, frame by frame. */
  const film = async (reel: FilmReel, signal: AbortSignal) => {
    let previous: TurnFrom | null = null;
    await untilAborted(prepareRenders(), signal);
    try {
      for (const [at, entry] of pages.entries()) {
        const clock = createFilmClock();
        flushSync(() => setFilming({ index: at, clock, pages }));
        const node = filmNode.current;
        if (!node) continue;
        await filmPage({
          reel,
          node,
          clock,
          format,
          signal,
          turn: turnInto(previous, entry, node),
          settle: async () => {
            await settleMounted(signal);
            await imagesLoaded(node);
          },
          onFrame: (progress) => showFilmed((at + progress) / pages.length),
        });
        previous = { id: entry.id, anchor: measureTurnPoint(node, "anchor") };
      }
    } finally {
      setFilming(null);
    }
  };
  /** Films every page as a finished still, turned into from the one before. */
  const filmStills = async (reel: FilmReel, signal: AbortSignal) => {
    const pictured = await picture(everyPage(), signal);
    for (const [at, { canvas, turn }] of pictured.entries()) {
      await filmStill({
        reel,
        page: canvas,
        turn,
        signal,
        onFrame: (progress) => showFilmed((at + progress) / pictured.length),
      });
    }
  };
  const saveVideo = useMutation({
    mutationFn: async (kind: RitualVideoKind) => {
      const { extension, createReel } = await prepareFilm(format);
      if (!extension) throw new RuntimeError("Video recording is unsupported");
      // Asked first: filming takes minutes, and nothing should be lost to a dialog at the end.
      const path = await pickSavePath("the-ritual", extension);
      if (!path) return false;
      const controller = new AbortController();
      stopFilm.current = controller;
      const reel = createReel();
      try {
        await (kind === "quick" ? filmStills : film)(reel, controller.signal);
        setFilmed(null);
        await writeBlob(
          path,
          await reel.finish(controller.signal),
          controller.signal,
        );
        return true;
      } finally {
        reel.close();
        stopFilm.current = null;
        setFilmed(null);
      }
    },
    onSuccess: (saved) => saved && toast.success(t("ritual.story.savedVideo")),
    onError: saveFailed("saveVideo"),
    meta: { skipGlobalErrorHandler: true },
  });

  return {
    savePage,
    saveAll,
    saveVideo,
    busy: savePage.isPending || saveAll.isPending || saveVideo.isPending,
    prepareRenders,
    /** Pages laid out off screen to be pictured, and where each one landed. */
    exporting,
    exportNodes,
    /** The page being filmed, on its stepped clock, and where it landed. */
    filming,
    filmNode,
    /** What the video in progress shows: encoding, or how much is filmed. */
    filmingLabel:
      filmed === null
        ? t("ritual.story.recording")
        : t("ritual.story.filming", { percent: filmed }),
    stopFilming: () => stopFilm.current?.abort(),
  };
};
