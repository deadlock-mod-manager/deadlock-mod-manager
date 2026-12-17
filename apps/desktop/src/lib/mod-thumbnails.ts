import { invoke } from "@tauri-apps/api/core";
import { queryOptions, skipToken } from "@tanstack/react-query";
import { renderModelThumbnail } from "@/components/foundry/model-thumbnail";
import {
  analyzeDefaultFoundryHero,
  getPrimaryModelPath,
  resolveModVpk,
} from "./foundry";
import { decodeFoundryModel, releaseFoundryModel } from "./model-assets";
import { previewCaptureQueue } from "./preview-work-queue";
import type { ModPreviewInfo } from "@/types/generated/ModPreviewInfo";
import type { LocalMod } from "@/types/mods";

const memory = new Map<string, string>();
const MAX_MEMORY_IMAGES = 64;
type ThumbnailMod = Pick<LocalMod, "remoteId" | "installedVpks">;
type SkinRenderMod = ThumbnailMod &
  Pick<LocalMod, "downloadedAt" | "activeVariantArchive">;

const remember = (identity: string, image: string) => {
  memory.delete(identity);
  memory.set(identity, image);
  if (memory.size > MAX_MEMORY_IMAGES) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
  return image;
};

// The disk cache takes a 64-character hex name.
const cacheIdentity = async (key: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
};

const localCoverIdentity = (remoteId: string) =>
  cacheIdentity(`dmm-local-cover-1:${remoteId}`);

const keepCover = async (identity: string, dataUrl: string) => {
  await invoke("foundry_save_thumbnail", {
    identity,
    png: dataUrl.slice(dataUrl.indexOf(",") + 1),
  });
  return remember(identity, dataUrl);
};

/** Keeps a cover rendered before import as the new mod's library thumbnail. */
export const saveLocalCover = async (remoteId: string, dataUrl: string) =>
  keepCover(await localCoverIdentity(remoteId), dataUrl);

const localModThumbnail = async (
  mod: ThumbnailMod,
  profileFolder: string | null,
  signal: AbortSignal,
): Promise<string | null> => {
  // Local imports have a unique id. Deployment paths and enablement are not
  // revisions of their cover: read the saved image before resolving any VPK.
  const identity = await localCoverIdentity(mod.remoteId);
  signal.throwIfAborted();
  const cached = memory.get(identity);
  if (cached) return remember(identity, cached);
  return previewCaptureQueue.run(async () => {
    const existing =
      memory.get(identity) ??
      (await invoke<string | null>("foundry_read_thumbnail", { identity }));
    signal.throwIfAborted();
    if (existing) return remember(identity, existing);
    const filePath = await resolveModVpk(
      mod.remoteId,
      mod.installedVpks,
      profileFolder,
    );
    signal.throwIfAborted();
    const info = await invoke<ModPreviewInfo>("foundry_mod_preview_info", {
      filePath,
    });
    signal.throwIfAborted();
    // Reuse covers produced before the import-based cache key was introduced.
    const previous = await invoke<string | null>("foundry_read_thumbnail", {
      identity: info.identity,
    });
    signal.throwIfAborted();
    if (previous) return keepCover(identity, previous);
    const png = await renderCover(info, signal);
    if (!png) return null;
    signal.throwIfAborted();
    await invoke("foundry_save_thumbnail", { identity, png });
    return remember(identity, `data:image/png;base64,${png}`);
  }, signal);
};

/** The image cropped to its opaque pixels, or itself when nothing is drawn. */
const trimToDrawn = async (image: Blob): Promise<Blob> => {
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) return image;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data, width, height } = context.getImageData(
    0,
    0,
    canvas.width,
    canvas.height,
  );
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3] > 16) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
  if (right < left) return image;
  const crop = document.createElement("canvas");
  crop.width = right - left + 1;
  crop.height = bottom - top + 1;
  crop.getContext("2d")?.drawImage(canvas, -left, -top);
  return (
    (await new Promise<Blob | null>((resolve) =>
      crop.toBlob(resolve, "image/png"),
    )) ?? image
  );
};

/** The hero model a VPK ships, rendered as a base64 PNG, or null without one. */
const renderCover = async (
  info: Pick<ModPreviewInfo, "filePath" | "modelPath" | "ambiguousHero">,
  signal: AbortSignal,
  size?: number,
): Promise<string | null> => {
  if (!info.modelPath || info.ambiguousHero) return null;
  const model = await decodeFoundryModel(
    info.filePath,
    info.modelPath,
    null,
    signal,
  );
  try {
    // Partial previews need viewer diagnostics, rather than an accurate-looking cover.
    if (model.report?.issues.length) return null;
    const render = await renderModelThumbnail(model, signal, size);
    // A model's bounds can reach well past the body; framing needs the drawn pixels.
    const image = render && size ? await trimToDrawn(render) : render;
    if (!image) return null;
    const bytes = new Uint8Array(await image.arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  } finally {
    releaseFoundryModel(model);
  }
};

/**
 * Any installed skin's own model, keyed by its VPK content so an update renders
 * again; apart from the local covers, which are keyed by import.
 */
const skinRender = (
  mod: ThumbnailMod,
  profileFolder: string | null,
  signal: AbortSignal,
) =>
  previewCaptureQueue.run(async () => {
    const filePath = await resolveModVpk(
      mod.remoteId,
      mod.installedVpks,
      profileFolder,
    );
    signal.throwIfAborted();
    const info = await invoke<ModPreviewInfo>("foundry_mod_preview_info", {
      filePath,
    });
    signal.throwIfAborted();
    const identity = await cacheIdentity(`dmm-skin-render-3:${info.identity}`);
    const existing =
      memory.get(identity) ??
      (await invoke<string | null>("foundry_read_thumbnail", { identity }));
    signal.throwIfAborted();
    if (existing) return remember(identity, existing);
    // Large enough for a mirror's waist-up crop in a 2x export.
    const png = await renderCover(info, signal, 1024);
    if (!png) return null;
    signal.throwIfAborted();
    await invoke("foundry_save_thumbnail", { identity, png });
    return remember(identity, `data:image/png;base64,${png}`);
  }, signal);

/** A render is made once and kept; one that fails stays failed rather than retrying a decode. */
const RENDER_QUERY = {
  networkMode: "always",
  staleTime: Infinity,
  gcTime: 5 * 60_000,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
  meta: { skipGlobalErrorHandler: true },
} as const;

/** An installed skin's own render; no query while `mod` is null. */
export const skinRenderOptions = (
  mod: SkinRenderMod | null,
  profileFolder: string | null,
) =>
  queryOptions({
    ...RENDER_QUERY,
    queryKey: [
      "skin-render",
      mod?.remoteId ?? null,
      mod?.installedVpks ?? [],
      mod?.activeVariantArchive ?? null,
      mod?.downloadedAt ?? null,
      profileFolder,
    ],
    queryFn: mod
      ? ({ signal }) => skinRender(mod, profileFolder, signal)
      : skipToken,
  });

/** The hero's own model, as the game ships it. Kept in memory only, so a game patch renders it again. */
export const defaultHeroRenderOptions = (hero: string) =>
  queryOptions({
    queryKey: ["default-hero-render", hero],
    queryFn: ({ signal }) =>
      previewCaptureQueue.run(async () => {
        const manifest = await analyzeDefaultFoundryHero(hero);
        signal.throwIfAborted();
        const png = await renderCover(
          {
            filePath: manifest.filePath,
            modelPath: getPrimaryModelPath(manifest),
            ambiguousHero: false,
          },
          signal,
          1024,
        );
        return png ? `data:image/png;base64,${png}` : null;
      }, signal),
    ...RENDER_QUERY,
  });

/**
 * A cover for a mod not imported yet, from the first VPK with a hero model.
 * Queued ahead of library thumbnails, since someone is waiting on it.
 */
const filesCover = (filePaths: string[], signal: AbortSignal) =>
  previewCaptureQueue.run(
    async () => {
      for (const filePath of filePaths) {
        const info = await invoke<ModPreviewInfo>("foundry_mod_preview_info", {
          filePath,
        });
        signal.throwIfAborted();
        const png = await renderCover(info, signal);
        if (png) return `data:image/png;base64,${png}`;
      }
      return null;
    },
    signal,
    1,
  );

export const filesCoverOptions = (filePaths: string[]) =>
  queryOptions({
    queryKey: ["files-cover", filePaths],
    queryFn: ({ signal }) => filesCover(filePaths, signal),
    enabled: filePaths.length > 0,
    // Local reads and rendering: React Query's default would pause while offline.
    networkMode: "always",
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });

export const localModThumbnailOptions = (
  mod: ThumbnailMod,
  profileFolder: string | null,
) =>
  queryOptions({
    queryKey: ["local-mod-thumbnail", mod.remoteId],
    queryFn: ({ signal }) => localModThumbnail(mod, profileFolder, signal),
    networkMode: "always",
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });
