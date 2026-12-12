import { RuntimeError } from "@deadlock-mods/common/client-errors";
import { flushSync } from "react-dom";
import { createViewerRecorder } from "@/components/foundry/viewer-capture";
import {
  createFilmEncoder,
  FILM_BITRATE,
  filmEncoderConfig,
} from "./film-encoder";
import { drawTurn, type PageTurn, TURN_FRAMES } from "./page-turn";
import type { FilmClock } from "./ritual-clock";
import {
  type RitualFormat,
  renderPage,
  VIDEO_TYPES,
  videoExtension,
} from "./story-export";

const FILM_FPS = 24;
const FRAME_MS = 1000 / FILM_FPS;
/** Every page plays at least this long, and no entrance is filmed past the cap. */
const MIN_ENTRANCE_MS = 1200;
const MAX_ENTRANCE_MS = 6000;
/** Background loops that outlast any entrance: they keep moving but don't hold the page. */
const AMBIENT = new Set(["ritual-drift", "ritual-smoke"]);
/** Once its entrance has played, a page is held this much longer, then turned into the next. */
const HOLD_MS = 1200;
const FRAME_QUALITY = 0.9;
/** A still page's time on screen, and how much the camera closes in on it meanwhile. */
const STILL_MS = 2800;
const STILL_PUSH = 0.05;
/** Frames decoded ahead of the one on screen, so playback never waits on a decode. */
const DECODE_AHEAD = 12;
const MIN_FRAME_GAP_MS = 4;

const nextTask = () =>
  new Promise<void>((resolve) => window.setTimeout(resolve, 0));

const toJpeg = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new RuntimeError("Could not capture a film frame")),
      "image/jpeg",
      FRAME_QUALITY,
    ),
  );

/**
 * Moves every animation on the page to `time`, each counted from the frame it
 * first appeared on, and returns when the last of them that ends has ended.
 */
const seekAnimations = (
  node: HTMLElement,
  born: Map<Animation, number>,
  time: number,
) => {
  let end = 0;
  for (const animation of node.getAnimations({ subtree: true })) {
    const start = born.get(animation) ?? time;
    born.set(animation, start);
    animation.pause();
    animation.currentTime = time - start;
    if (
      animation instanceof CSSAnimation &&
      AMBIENT.has(animation.animationName)
    )
      continue;
    // Chromium reports milliseconds as a plain number; anything else is skipped.
    const ends = Number(animation.effect?.getComputedTiming().endTime);
    if (Number.isFinite(ends)) end = Math.max(end, start + ends);
  }
  return end;
};

/**
 * Films a page that has just mounted on `clock`, one frame at a time, until
 * its entrance and the hold after it have played. The page is held at its
 * first frame while `settle` waits for its data. Its first frames play
 * through `turn` from the page before. `onFrame` gets the page's progress,
 * from 0 to 1, never going back.
 */
export const filmPage = async ({
  node,
  clock,
  format,
  signal,
  settle,
  onFrame,
  reel,
  turn,
}: {
  reel: FilmReel;
  turn: PageTurn | null;
  node: HTMLElement;
  clock: FilmClock;
  format: RitualFormat;
  signal: AbortSignal;
  settle: () => Promise<void>;
  onFrame: (progress: number) => void;
}) => {
  const born = new Map<Animation, number>();
  seekAnimations(node, born, 0);
  await settle();
  await reel.beginPage(turn);
  let holdEnd = Number.POSITIVE_INFINITY;
  let progress = 0;
  let last: Blob | undefined;
  for (let time = 0; ; time += FRAME_MS) {
    signal.throwIfAborted();
    flushSync(() => clock.advance(time));
    await nextTask();
    const ends = seekAnimations(node, born, time);
    const until = Math.min(
      MAX_ENTRANCE_MS,
      Math.max(MIN_ENTRANCE_MS, ends, clock.pending() ? time + FRAME_MS : 0),
    );
    // Rendering is too slow to film the hold too: it repeats the entrance's last frame.
    const frame =
      holdEnd < Number.POSITIVE_INFINITY && last
        ? last
        : await toJpeg(await renderPage(node, format, time === 0));
    last = frame;
    await reel.keep(frame);
    if (time >= until) holdEnd = Math.min(holdEnd, time + HOLD_MS);
    progress = Math.max(
      progress,
      Math.min(1, time / Math.min(holdEnd, until + HOLD_MS)),
    );
    onFrame(progress);
    if (time >= holdEnd) return;
  }
};

/**
 * Films a finished page as a still that the camera slowly pushes into, its
 * first frames turning from the page before. Far quicker than `filmPage`:
 * the page is pictured once.
 */
export const filmStill = async ({
  reel,
  page,
  turn,
  signal,
  onFrame,
}: {
  reel: FilmReel;
  page: HTMLCanvasElement;
  turn: PageTurn | null;
  signal: AbortSignal;
  onFrame: (progress: number) => void;
}) => {
  const canvas = document.createElement("canvas");
  canvas.width = page.width;
  canvas.height = page.height;
  const context = canvas.getContext("2d");
  if (!context) throw new RuntimeError("No 2D canvas to film on");
  await reel.beginPage(turn);
  const frames = Math.round(STILL_MS / FRAME_MS);
  for (let index = 0; index < frames; index++) {
    signal.throwIfAborted();
    const zoom = 1 + (STILL_PUSH * index) / frames;
    const width = page.width * zoom;
    const height = page.height * zoom;
    context.drawImage(
      page,
      (page.width - width) / 2,
      (page.height - height) / 2,
      width,
      height,
    );
    await reel.keep(await toJpeg(canvas));
    onFrame((index + 1) / frames);
  }
};

type FilmedPage = { frames: Blob[]; turn: PageTurn | null };
type Shot = { frame: Blob; from?: Blob; turn?: PageTurn; progress: number };

/** Every frame of the video: each page as filmed, its first frames turning from the page before. */
const filmShots = (pages: FilmedPage[]) => {
  const shots: Shot[] = [];
  let previous: Blob | undefined;
  for (const { frames, turn } of pages) {
    for (const [index, frame] of frames.entries()) {
      const turning = turn && previous && index < TURN_FRAMES;
      shots.push(
        turning
          ? { frame, from: previous, turn, progress: (index + 1) / TURN_FRAMES }
          : { frame, progress: 1 },
      );
    }
    previous = frames.at(-1) ?? previous;
  }
  return shots;
};

/**
 * Plays the filmed pages back on a canvas at their own pace and records it.
 * Recording runs in real time, so it takes as long as the video.
 */
const recordFilm = async (
  pages: FilmedPage[],
  signal: AbortSignal,
): Promise<Blob> => {
  const shots = filmShots(pages);
  const first = shots[0];
  if (!first) throw new RuntimeError("No page to record");
  const decoded = new Map<Blob, Promise<ImageBitmap>>();
  const decode = (blob: Blob) => {
    const known = decoded.get(blob);
    if (known) return known;
    const bitmap = createImageBitmap(blob);
    // Frames decoded ahead may never be drawn; draw() still sees the rejection.
    bitmap.catch(() => {});
    decoded.set(blob, bitmap);
    return bitmap;
  };
  const decodeAhead = (from: number) => {
    for (const shot of shots.slice(from, from + DECODE_AHEAD)) {
      void decode(shot.frame);
      if (shot.from) void decode(shot.from);
    }
  };
  const release = (keep: Set<Blob>) => {
    for (const [blob, bitmap] of decoded) {
      if (keep.has(blob)) continue;
      decoded.delete(blob);
      void bitmap.then(
        (image) => image.close(),
        () => {},
      );
    }
  };

  const size = await decode(first.frame);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new RuntimeError("No 2D canvas to record on");
  const draw = async (shot: Shot) => {
    const frame = await decode(shot.frame);
    if (!shot.from || !shot.turn) {
      context.drawImage(frame, 0, 0, canvas.width, canvas.height);
      return;
    }
    const from = await decode(shot.from);
    drawTurn(
      context,
      from,
      frame,
      canvas.width,
      canvas.height,
      shot.progress,
      shot.turn,
    );
  };

  decodeAhead(0);
  await draw(first);
  const total = shots.length * FRAME_MS;
  const recorder = createViewerRecorder(canvas, {
    // Stopped below once the last frame is drawn; this only guards a stuck playback.
    limitMs: total * 2 + 10_000,
    bitsPerSecond: FILM_BITRATE,
    frameRate: 0,
    keyframeEveryMs: 1000,
    mimeTypes: VIDEO_TYPES,
  });
  const recording = recorder.record();
  // The recorder's limit resolves with what it has so far: a stalled playback must fail, not save it.
  let ended = false;
  recording.then(
    () => {
      ended = true;
    },
    () => {},
  );
  try {
    const started = performance.now();
    for (const [index, shot] of shots.entries()) {
      signal.throwIfAborted();
      decodeAhead(index + 1);
      await draw(shot);
      recorder.frame();
      release(
        new Set(
          shots
            .slice(index, index + DECODE_AHEAD)
            .flatMap((ahead) =>
              ahead.from ? [ahead.frame, ahead.from] : [ahead.frame],
            ),
        ),
      );
      // Even when catching up, frames stay apart: the recorder stamps them to the millisecond.
      const due = started + (index + 1) * FRAME_MS - performance.now();
      await new Promise((resolve) =>
        window.setTimeout(resolve, Math.max(MIN_FRAME_GAP_MS, due)),
      );
      if (ended)
        throw new RuntimeError(
          "Film playback stalled past the recording limit",
        );
    }
    recorder.stop();
    const film = await recording;
    signal.throwIfAborted();
    return film;
  } finally {
    recorder.dispose();
    release(new Set());
  }
};

/** Where filmed frames go, page by page, until the video is finished. */
export type FilmReel = {
  /** A page starts: its first frames turn from the last one kept, by `turn`. */
  beginPage: (turn: PageTurn | null) => Promise<void>;
  keep: (frame: Blob) => Promise<void>;
  finish: (signal: AbortSignal) => Promise<Blob>;
  close: () => void;
};

/** Encodes frames as they are filmed, straight into an MP4. */
const encodedReel = (config: VideoEncoderConfig): FilmReel => {
  const encoder = createFilmEncoder(config, FILM_FPS);
  let last: ImageBitmap | null = null;
  let turning: { from: ImageBitmap; turn: PageTurn; step: number } | null =
    null;
  // Encoding runs behind filming; at most one frame waits, so memory stays flat.
  let encoding = Promise.resolve();
  const queue = async (work: () => Promise<void>) => {
    await encoding;
    encoding = work();
    // Observed now, still thrown by the next reel call that awaits it.
    encoding.catch(() => {});
  };
  const endTurn = () => {
    turning?.from.close();
    turning = null;
  };
  return {
    beginPage: (turn) =>
      queue(async () => {
        endTurn();
        if (!turn || !last) return;
        turning = { from: last, turn, step: 0 };
        last = null;
      }),
    keep: (frame) =>
      queue(async () => {
        const image = await createImageBitmap(frame);
        const current = turning;
        try {
          if (current) {
            current.step++;
            const progress = current.step / TURN_FRAMES;
            await encoder.frame((context, width, height) =>
              drawTurn(
                context,
                current.from,
                image,
                width,
                height,
                progress,
                current.turn,
              ),
            );
            if (current.step >= TURN_FRAMES) endTurn();
          } else {
            await encoder.frame((context, width, height) =>
              context.drawImage(image, 0, 0, width, height),
            );
          }
        } catch (error) {
          image.close();
          throw error;
        }
        last?.close();
        last = image;
      }),
    finish: async (signal) => {
      await encoding;
      const film = await encoder.finish();
      signal.throwIfAborted();
      return film;
    },
    // A cancelled film still has one frame encoding: close behind it, not under it.
    close: () => {
      void encoding
        .catch(() => {})
        .finally(() => {
          endTurn();
          last?.close();
          encoder.close();
        });
    },
  };
};

/** Keeps every frame, then records the video in real time, where the webview can't encode. */
const recordedReel = (): FilmReel => {
  const pages: FilmedPage[] = [];
  return {
    beginPage: async (turn) => {
      pages.push({ frames: [], turn });
    },
    keep: async (frame) => {
      pages.at(-1)?.frames.push(frame);
    },
    finish: (signal) => recordFilm(pages, signal),
    close: () => {},
  };
};

/** The file extension the film will have, and where its frames should go. */
export const prepareFilm = async (format: RitualFormat) => {
  const encoded = await filmEncoderConfig(format, FILM_FPS);
  return {
    extension: encoded ? "mp4" : videoExtension(),
    createReel: () => (encoded ? encodedReel(encoded) : recordedReel()),
  };
};
