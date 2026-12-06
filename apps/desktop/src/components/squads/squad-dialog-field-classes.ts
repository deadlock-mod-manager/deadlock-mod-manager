/** Field boxes of the Squads dialogs, from the Pencil Field, Input and Notice frames. */
export const SQUAD_FIELD = "flex flex-col gap-1.5";

const LABEL = "font-semibold text-xs";
export const SQUAD_FIELD_LABEL = `${LABEL} leading-[1.21]`;
export const PICK_FIELD_LABEL = `${LABEL} leading-[1.33]`;

const INPUT =
  "h-9 rounded-[8px] bg-background text-[13px] shadow-none md:text-[13px]";
export const SQUAD_FIELD_INPUT = `${INPUT} px-3 leading-[1.21] focus-visible:border-primary focus-visible:ring-0`;
export const PICK_FIELD_INPUT = `${INPUT} px-[11px] leading-[1.33]`;

export const SQUAD_FIELD_NOTICE =
  "flex items-start gap-2.5 rounded-[10px] bg-white/[0.03] px-3 py-2.5 text-muted-foreground text-xs leading-[1.45] [&_svg]:size-[15px] [&_svg]:shrink-0";
