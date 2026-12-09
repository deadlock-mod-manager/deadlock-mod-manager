import type { CSSProperties, RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { PageTurn } from "@/lib/ritual/page-turn";
import { cn } from "@/lib/utils";
import { RitualStoryPage } from "./ritual-story-page";
import type { StoryPage } from "./ritual-story-pages";

/** The page being turned away from, and how, once the incoming page is laid out. */
export type Turning = { from: number; turn: PageTurn | null };

type TurnStyle = CSSProperties & Record<"--ox" | "--oy" | "--wash", string>;
type TurnState = PageTurn["kind"] | "pending";

/** The page turned away from: it sinks back, is parted by curtains, or lifts off like a leaf. */
const TURN_OUT = {
  pending: "",
  iris: "ritual-turn-sink",
  curtain: "",
  flip: "ritual-turn-leaf z-30",
} satisfies Record<TurnState, string>;
/** The page turned to, held hidden while the turn is measured. */
const TURN_IN = {
  pending: "opacity-0",
  iris: "z-20",
  curtain: "ritual-turn-reveal z-20",
  flip: "",
} satisfies Record<TurnState, string>;
const TURN_OPENING = {
  diamond: "ritual-turn-diamond",
  circle: "ritual-turn-circle",
} satisfies Record<PageTurn["opening"], string>;
const TURN_RIM = {
  diamond: "ritual-turn-diamond-rim",
  circle: "ritual-turn-circle-rim",
} satisfies Record<PageTurn["opening"], string>;
const CURTAINS = ["left-0", "right-0 ritual-turn-curtain-right"];

/**
 * The story on screen: the current page, and while one turns, the page it
 * leaves with the turn between them. A click on the left third turns back.
 */
export const RitualTurningStage = ({
  pages,
  index,
  turning,
  pageNodes,
  zoom,
  recording,
  onTurn,
}: {
  pages: StoryPage[];
  index: number;
  turning: Turning | null;
  /** Filled with each laid-out page, for measuring where a turn starts. */
  pageNodes: RefObject<Map<number, HTMLDivElement>>;
  zoom: number;
  /** Played for a screen recorder: no cursor, no clicks. */
  recording: boolean;
  onTurn: (step: number) => void;
}) => {
  const { t } = useTranslation();
  const page = pages[index];
  if (!page) return null;
  const pageRef = (at: number) => (node: HTMLDivElement | null) => {
    if (node) pageNodes.current.set(at, node);
    else pageNodes.current.delete(at);
  };
  const leaving =
    turning && turning.from !== index ? pages[turning.from] : undefined;
  const turnKind = turning?.turn?.kind ?? "pending";
  const turnOpening = turning?.turn?.opening ?? "diamond";
  const turnStyle: TurnStyle | undefined = turning?.turn
    ? {
        "--ox": `${turning.turn.origin.x * 100}%`,
        "--oy": `${turning.turn.origin.y * 100}%`,
        "--wash": turning.turn.wash,
      }
    : undefined;
  return (
    <section
      aria-label={t("ritual.title")}
      aria-roledescription={t("ritual.story.roleDescription")}
      className={cn(
        "relative select-none overflow-hidden",
        recording
          ? "cursor-none"
          : "cursor-pointer rounded-md shadow-[0_30px_80px_-20px_oklch(0.1_0.01_70/0.9)]",
      )}
      onClick={(event) => {
        if (recording) return;
        const box = event.currentTarget.getBoundingClientRect();
        onTurn(event.clientX - box.left < box.width / 3 ? -1 : 1);
      }}
      style={{ zoom }}>
      <div className='relative bg-[oklch(0.1_0.01_60)]' style={turnStyle}>
        {leaving && turning && (
          <div
            className={cn("absolute inset-0", TURN_OUT[turnKind])}
            key={leaving.id}
            ref={pageRef(turning.from)}>
            <RitualStoryPage
              active
              count={pages.length}
              entry={leaving}
              index={turning.from}
            />
          </div>
        )}
        {turnKind === "iris" && (
          <div className='ritual-turn-glow absolute inset-0 z-10' key='rim'>
            <div
              className={cn(
                "absolute inset-0 bg-[oklch(0.82_0.11_82)]",
                TURN_RIM[turnOpening],
              )}
            />
          </div>
        )}
        {turnKind === "curtain" &&
          CURTAINS.map((side) => (
            <div
              className={cn(
                "ritual-turn-curtain absolute inset-y-0 z-30 w-1/2",
                side,
              )}
              key={side}
            />
          ))}
        <div
          className={cn(
            "relative",
            leaving && TURN_IN[turnKind],
            leaving && turnKind === "iris" && TURN_OPENING[turnOpening],
          )}
          key={page.id}
          ref={pageRef(index)}>
          <RitualStoryPage
            active
            count={pages.length}
            entry={page}
            index={index}
          />
        </div>
      </div>
    </section>
  );
};
