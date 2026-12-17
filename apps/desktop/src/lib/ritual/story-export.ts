import { getFontEmbedCSS, toCanvas } from "html-to-image";

/** Wide pages for screens; tall ones for vertical video apps. */
export type RitualFormat = "wide" | "tall";

/** Pages are laid out at this size and exported twice as large: 1920x1080 or 1080x1920. */
export const PAGE_SIZE = {
  wide: { width: 960, height: 540 },
  tall: { width: 540, height: 960 },
} as const satisfies Record<RitualFormat, { width: number; height: number }>;
export const EXPORT_RATIO = 2;
// html-to-image otherwise swaps a failed image for nothing, for the whole session.
const TRANSPARENT_PIXEL =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

export const VIDEO_TYPES = [
  // High profile first: Baseline smears fine detail into blocks at 1080x1920.
  "video/mp4;codecs=avc1.640028",
  "video/mp4;codecs=avc1.42E01E",
  "video/mp4",
  "video/webm;codecs=vp9",
  "video/webm",
];

/** The styles an SVG child can take from a class or an animation. */
const SVG_STYLES = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-opacity",
  "stroke-width",
  "stroke-dasharray",
  "stroke-dashoffset",
  "opacity",
  "color",
  "filter",
  "font-family",
  "font-size",
  "font-weight",
  "letter-spacing",
  "transform",
  "transform-box",
  "transform-origin",
  "scale",
  "rotate",
  "translate",
  "visibility",
  "mix-blend-mode",
];

/**
 * html-to-image copies an <svg> as is, without the styles its children get
 * from classes or animations: pin those inline while it renders.
 */
const pinSvgStyles = (node: HTMLElement) => {
  const elements = [...node.querySelectorAll<SVGElement>("svg *")].filter(
    (element) =>
      element.hasAttribute("class") || element.getAnimations().length > 0,
  );
  // Every read before any write: a write between reads forces a style recalc each time.
  const pinned = elements.map((element) => {
    const computed = getComputedStyle(element);
    return {
      element,
      style: element.getAttribute("style") ?? "",
      values: SVG_STYLES.map((name) => computed.getPropertyValue(name)),
    };
  });
  for (const { element, values } of pinned)
    SVG_STYLES.forEach((name, at) =>
      element.style.setProperty(name, values[at] ?? ""),
    );
  return () => {
    for (const { element, style } of pinned)
      element.setAttribute("style", style);
  };
};

// A page's fonts are inlined once, not again on every frame filmed of it.
const fontEmbeds = new WeakMap<HTMLElement, Promise<string>>();

export const renderPage = async (
  node: HTMLElement,
  format: RitualFormat,
  /** Refetches the page's images; a filmed page skips that on every frame after its first. */
  fresh = true,
): Promise<HTMLCanvasElement> => {
  const fonts = fontEmbeds.get(node) ?? getFontEmbedCSS(node);
  fontEmbeds.set(node, fonts);
  const fontEmbedCSS = await fonts.catch((error) => {
    fontEmbeds.delete(node);
    throw error;
  });
  const unpin = pinSvgStyles(node);
  try {
    return await toCanvas(node, {
      pixelRatio: EXPORT_RATIO,
      cacheBust: fresh,
      fontEmbedCSS,
      imagePlaceholder: TRANSPARENT_PIXEL,
      ...PAGE_SIZE[format],
    });
  } finally {
    unpin();
  }
};

export const canvasToPng = (canvas: HTMLCanvasElement): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob(resolve, "image/png"));

/** The extension the video will be saved under, from what this webview can record; null when it can't. */
export const videoExtension = () => {
  const type = VIDEO_TYPES.find((candidate) =>
    MediaRecorder.isTypeSupported(candidate),
  );
  if (!type) return null;
  return type.startsWith("video/mp4") ? "mp4" : "webm";
};
