import { RuntimeError } from "@deadlock-mods/common/client-errors";
import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { EXPORT_RATIO, PAGE_SIZE, type RitualFormat } from "./story-export";

const CODEC = "avc1.640028";
// What vertical video apps take in at 1080x1920; they re-encode it anyway.
export const FILM_BITRATE = 16_000_000;
/** Encoded frames waiting at most, so filming never runs far ahead of the encoder. */
const MAX_QUEUE = 8;
const ACCELERATIONS: HardwareAcceleration[] = [
  "prefer-hardware",
  "no-preference",
];

const encoderConfig = (
  format: RitualFormat,
  fps: number,
  hardwareAcceleration: HardwareAcceleration,
): VideoEncoderConfig => ({
  codec: CODEC,
  width: PAGE_SIZE[format].width * EXPORT_RATIO,
  height: PAGE_SIZE[format].height * EXPORT_RATIO,
  bitrate: FILM_BITRATE,
  framerate: fps,
  hardwareAcceleration,
});

/**
 * How this webview can encode the film itself, on the GPU first, then the CPU;
 * null where it can't, and the film is recorded in real time instead.
 */
export const filmEncoderConfig = async (format: RitualFormat, fps: number) => {
  if (!("VideoEncoder" in window)) return null;
  for (const acceleration of ACCELERATIONS) {
    const config = encoderConfig(format, fps, acceleration);
    const { supported } = await VideoEncoder.isConfigSupported(config).catch(
      () => ({ supported: false }),
    );
    if (supported) return config;
  }
  return null;
};

/**
 * An MP4 written frame by frame as the pages are filmed: each frame lasts
 * exactly 1/`fps` s, with a keyframe every second so players can seek cleanly.
 */
export const createFilmEncoder = (config: VideoEncoderConfig, fps: number) => {
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: {
      codec: "avc",
      width: config.width,
      height: config.height,
      frameRate: fps,
    },
    fastStart: "in-memory",
  });
  let failure: DOMException | null = null;
  let wakeDrain: (() => void) | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => {
      failure = error;
      wakeDrain?.();
    },
  });
  encoder.configure(config);
  const canvas = document.createElement("canvas");
  canvas.width = config.width;
  canvas.height = config.height;
  const context = canvas.getContext("2d");
  if (!context) throw new RuntimeError("No 2D canvas to encode from");
  let count = 0;

  const drained = () =>
    new Promise<void>((resolve) => {
      wakeDrain = resolve;
      encoder.addEventListener("dequeue", () => resolve(), { once: true });
    });

  /** Encodes whatever is on the canvas as the next frame. */
  const encode = async () => {
    if (failure) throw failure;
    while (encoder.encodeQueueSize > MAX_QUEUE) {
      await drained();
      if (failure) throw failure;
    }
    const frame = new VideoFrame(canvas, {
      timestamp: Math.round((count * 1_000_000) / fps),
      duration: Math.round(1_000_000 / fps),
    });
    try {
      encoder.encode(frame, { keyFrame: count % fps === 0 });
    } finally {
      frame.close();
    }
    count++;
  };

  return {
    /** Lets `paint` draw the next frame, and encodes it. */
    async frame(
      paint: (
        context: CanvasRenderingContext2D,
        width: number,
        height: number,
      ) => void,
    ) {
      paint(context, canvas.width, canvas.height);
      await encode();
    },
    async finish(): Promise<Blob> {
      await encoder.flush();
      if (failure) throw failure;
      encoder.close();
      muxer.finalize();
      return new Blob([muxer.target.buffer], { type: "video/mp4" });
    },
    close() {
      if (encoder.state !== "closed") encoder.close();
    },
  };
};
