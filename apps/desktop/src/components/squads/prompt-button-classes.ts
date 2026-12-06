/** Button boxes of the Squads screens, from the Pencil Button components. */

/** The 34px button of squad cards and headers: 8px radius, 14px sides, 13px label. */
export const SQUAD_BUTTON = "h-[34px] rounded-[8px] px-3.5 text-[13px]";

/** Prompt cards and dialogs, at 13px. */
export const PROMPT_PRIMARY_BUTTON = `${SQUAD_BUTTON} font-semibold leading-[1.21] shadow-none`;

export const PROMPT_OUTLINE_BUTTON =
  "h-[34px] rounded-[8px] px-[13px] font-semibold text-[13px] leading-[1.21] shadow-none";

export const PROMPT_GHOST_BUTTON =
  "h-[30px] rounded-[8px] px-2.5 font-normal text-[13px] text-muted-foreground leading-[1.21]";

/** Skin dialogs: 32px tall, 13px label. */
export const SKIN_DIALOG_BUTTON = {
  primary: "h-8 px-3.5 font-semibold text-[13px] shadow-none",
  outline: "h-8 px-[13px] font-semibold text-[13px] shadow-none",
  ghost: "h-auto px-2.5 py-1.5 font-normal text-[13px] text-muted-foreground",
} as const;

/** Buttons on a status line: 32px tall, 14px sides (the outline border counts toward them), semibold 12px. */
export const RECEPTION_LINE_BUTTON = {
  primary: "h-8 px-3.5 font-semibold text-xs shadow-none",
  outline: "h-8 px-[13px] font-semibold text-xs shadow-none",
} as const;

/** Squad rows: 32px tall, 8px radius, semibold 12px. */
const ROW_BUTTON = "h-8 rounded-[8px] font-semibold text-xs shadow-none";
export const ROW_PRIMARY_BUTTON = `${ROW_BUTTON} px-3.5 leading-[1.33]`;
export const ROW_OUTLINE_BUTTON = `${ROW_BUTTON} px-[13px] leading-4`;

/** State cards: 32px tall, 13px label. The side padding is set per variant. */
export const STATE_BUTTON =
  "h-8 rounded-[8px] font-semibold text-[13px] leading-4 shadow-none";

/** Offer toast and risk notice actions. */
export const OFFER_ACTION_BUTTON =
  "h-[33px] rounded-[8px] font-semibold text-[13px] leading-[17px] shadow-none";

export const ADVANCED_BUTTON =
  "h-auto gap-2 rounded-[8px] px-[13px] py-[7px] font-semibold text-[13px] leading-[1.2] shadow-none";
