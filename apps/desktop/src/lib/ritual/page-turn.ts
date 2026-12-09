import type { RitualFormat } from "./story-export";

/** How long a page turn lasts: 15 frames of the film. */
export const TURN_MS = 625;
export const TURN_FRAMES = 15;

type TurnKind = "iris" | "curtain" | "flip";
type TurnOpening = "diamond" | "circle";
/** A point on the page, as fractions of its width and height. */
export type TurnPoint = { x: number; y: number };

export type PageTurn = {
  kind: TurnKind;
  opening: TurnOpening;
  origin: TurnPoint;
  /** The incoming page's ground, washed over the outgoing one. */
  wash: string;
};

type TurnRecipe = {
  kind?: TurnKind;
  opening?: TurnOpening;
  /** Opens from the outgoing page's anchor instead of the incoming page's lane marker. */
  fromAnchor?: boolean;
};

/** Turns that carry a page's own motif into the next; every other turn is the diamond iris. */
const RECIPES = new Map<string, TurnRecipe>([
  // The Patron's eye opens onto the count.
  ["summon>intro", { opening: "circle", fromAnchor: true }],
  ["arsenal>look", { fromAnchor: true }],
  // The wardrobe's curtains close, and part on the urn.
  ["look>souls", { kind: "curtain" }],
  // The calendar's page is torn off onto the record.
  ["day>push", { kind: "flip" }],
  // The token is punched through into the ticket.
  ["token>ticket", { opening: "circle", fromAnchor: true }],
]);

const TURN_ANCHOR = "data-ritual-turn";

/** The centre of the element marked `name` inside `page`, as fractions of the page. */
export const measureTurnPoint = (
  page: Element | null,
  name: "anchor" | "lane" | "art",
): TurnPoint | null => {
  const target = page?.querySelector(`[${TURN_ANCHOR}="${name}"]`);
  if (!page || !target) return null;
  const box = page.getBoundingClientRect();
  const mark = target.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return null;
  return {
    x: (mark.left + mark.width / 2 - box.left) / box.width,
    y: (mark.top + mark.height / 2 - box.top) / box.height,
  };
};

/**
 * The turn from one page to the next. The iris opens from the incoming
 * page's lane marker in 16:9, and from its art in 9:16, where the top of
 * the frame sits under the apps' own buttons.
 */
export const resolveTurn = ({
  fromId,
  toId,
  format,
  wash,
  fromAnchor,
  to,
}: {
  fromId: string;
  toId: string;
  format: RitualFormat;
  wash: string;
  fromAnchor: TurnPoint | null;
  to: Element | null;
}): PageTurn => {
  const recipe = RECIPES.get(`${fromId}>${toId}`) ?? {};
  const own =
    format === "tall"
      ? measureTurnPoint(to, "art")
      : measureTurnPoint(to, "lane");
  const origin = (recipe.fromAnchor && fromAnchor) ||
    own || { x: 0.5, y: format === "tall" ? 0.27 : 0.4 };
  return {
    kind: recipe.kind ?? "iris",
    opening: recipe.opening ?? "diamond",
    origin,
    wash,
  };
};

/** Slow start, fast middle, soft landing, no overshoot. */
const easeInOut = (t: number) =>
  t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2;
const easeIn = (t: number) => t ** 3;

const GOLD = "oklch(0.82 0.11 82)";
const INK = "oklch(0.1 0.01 60)";

type Canvas = CanvasRenderingContext2D;

/** The radius at which `opening`, centred on `o`, covers the whole frame. */
const coverRadius = (
  opening: TurnOpening,
  ox: number,
  oy: number,
  width: number,
  height: number,
) => {
  const dx = Math.max(ox, width - ox);
  const dy = Math.max(oy, height - oy);
  return opening === "diamond" ? dx + dy : Math.hypot(dx, dy);
};

const tracePath = (
  context: Canvas,
  opening: TurnOpening,
  x: number,
  y: number,
  radius: number,
) => {
  context.beginPath();
  if (opening === "circle") {
    context.arc(x, y, Math.max(0, radius), 0, Math.PI * 2);
    return;
  }
  const r = Math.max(0, radius);
  context.moveTo(x - r, y);
  context.lineTo(x, y - r);
  context.lineTo(x + r, y);
  context.lineTo(x, y + r);
  context.closePath();
};

/** The outgoing page, sinking back under the incoming page's ground. */
const drawSinking = (
  context: Canvas,
  from: ImageBitmap,
  width: number,
  height: number,
  progress: number,
  wash: string,
) => {
  const scale = 1 - 0.03 * Math.min(1, progress / 0.8);
  context.fillStyle = INK;
  context.fillRect(0, 0, width, height);
  context.save();
  context.translate(width / 2, height / 2);
  context.scale(scale, scale);
  context.drawImage(from, -width / 2, -height / 2, width, height);
  context.restore();
  context.globalAlpha = 0.6 * Math.min(1, progress / 0.8);
  context.fillStyle = INK;
  context.fillRect(0, 0, width, height);
  context.globalAlpha = 0.5 * Math.min(1, progress / 0.5);
  context.fillStyle = wash;
  context.fillRect(0, 0, width, height);
  context.globalAlpha = 1;
};

const drawIris = (
  context: Canvas,
  from: ImageBitmap,
  to: ImageBitmap,
  width: number,
  height: number,
  progress: number,
  turn: PageTurn,
) => {
  drawSinking(context, from, width, height, progress, turn.wash);
  const ox = turn.origin.x * width;
  const oy = turn.origin.y * height;
  const rim = Math.min(width, height) * 0.012;
  const radius =
    easeInOut(progress) *
    (coverRadius(turn.opening, ox, oy, width, height) + rim * 2);
  context.save();
  context.shadowColor = GOLD;
  context.shadowBlur = rim * 3;
  context.fillStyle = GOLD;
  tracePath(context, turn.opening, ox, oy, radius);
  context.fill();
  context.restore();
  context.save();
  tracePath(context, turn.opening, ox, oy, radius - rim);
  context.clip();
  context.drawImage(to, 0, 0, width, height);
  context.restore();
};

const curtainCache = new WeakMap<Canvas, HTMLCanvasElement>();

/** One curtain: wine velvet in deep folds, a gold fringe on its leading edge. */
const curtainPanel = (context: Canvas, width: number, height: number) => {
  const cached = curtainCache.get(context);
  if (cached && cached.width === width && cached.height === height)
    return cached;
  const panel = document.createElement("canvas");
  panel.width = width;
  panel.height = height;
  const paint = panel.getContext("2d");
  if (!paint) return panel;
  const folds = paint.createLinearGradient(0, 0, width, 0);
  const count = 7;
  for (let fold = 0; fold <= count; fold++) {
    const at = fold / count;
    folds.addColorStop(at, "oklch(0.2 0.08 20)");
    if (fold < count)
      folds.addColorStop(at + 0.5 / count, "oklch(0.33 0.11 22)");
  }
  paint.fillStyle = folds;
  paint.fillRect(0, 0, width, height);
  const shade = paint.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, "oklch(0.1 0.03 20 / 0.6)");
  shade.addColorStop(0.3, "oklch(0.1 0.03 20 / 0)");
  shade.addColorStop(1, "oklch(0.1 0.03 20 / 0.45)");
  paint.fillStyle = shade;
  paint.fillRect(0, 0, width, height);
  paint.fillStyle = GOLD;
  paint.fillRect(width - Math.max(3, width * 0.012), 0, width, height);
  curtainCache.set(context, panel);
  return panel;
};

const drawCurtain = (
  context: Canvas,
  from: ImageBitmap,
  to: ImageBitmap,
  width: number,
  height: number,
  progress: number,
) => {
  const closing = progress < 0.5;
  const local = closing ? progress / 0.5 : (progress - 0.5) / 0.5;
  const shut = closing ? easeInOut(local) : 1 - easeInOut(local);
  context.drawImage(closing ? from : to, 0, 0, width, height);
  const half = width / 2;
  const panel = curtainPanel(context, Math.ceil(half), height);
  const reach = half * shut;
  context.drawImage(panel, reach - half, 0, half, height);
  context.save();
  context.translate(width - reach + half, 0);
  context.scale(-1, 1);
  context.drawImage(panel, 0, 0, half, height);
  context.restore();
};

const FLIP_STRIPS = 64;

/**
 * The outgoing page lifts off its top edge like a calendar leaf, in
 * perspective, showing the incoming page under it.
 */
const drawFlip = (
  context: Canvas,
  from: ImageBitmap,
  to: ImageBitmap,
  width: number,
  height: number,
  progress: number,
) => {
  const angle = easeIn(progress) * (Math.PI * 0.55);
  context.drawImage(to, 0, 0, width, height);
  context.globalAlpha = 0.55 * (1 - progress);
  context.fillStyle = INK;
  context.fillRect(0, 0, width, height);
  context.globalAlpha = 1;
  if (Math.cos(angle) <= 0) return;
  const depth = height * 1.4;
  const project = (y: number) => {
    // Tilting away from the viewer, so its bottom edge rises from the first frame.
    const scale = depth / (depth + y * Math.sin(angle));
    return { y: y * Math.cos(angle) * scale, scale };
  };
  const strip = height / FLIP_STRIPS;
  const sourceStrip = from.height / FLIP_STRIPS;
  for (let index = 0; index < FLIP_STRIPS; index++) {
    const top = project(index * strip);
    const bottom = project((index + 1) * strip);
    const span = (width * (top.scale + bottom.scale)) / 2;
    context.drawImage(
      from,
      0,
      index * sourceStrip,
      from.width,
      sourceStrip,
      (width - span) / 2,
      top.y,
      span,
      Math.max(1, bottom.y - top.y + 0.5),
    );
  }
  // The leaf darkens as it turns away from the light.
  context.globalAlpha = 0.6 * Math.sin(angle);
  context.fillStyle = INK;
  context.fillRect(0, 0, width, project(height).y);
  context.globalAlpha = 1;
};

/** Paints the frame `progress` (0 to 1) of the way through `turn`. */
export const drawTurn = (
  context: Canvas,
  from: ImageBitmap,
  to: ImageBitmap,
  width: number,
  height: number,
  progress: number,
  turn: PageTurn,
) => {
  context.globalAlpha = 1;
  if (progress >= 1) {
    context.drawImage(to, 0, 0, width, height);
    return;
  }
  if (turn.kind === "curtain")
    return drawCurtain(context, from, to, width, height, progress);
  if (turn.kind === "flip")
    return drawFlip(context, from, to, width, height, progress);
  drawIris(context, from, to, width, height, progress, turn);
};
