import {
  PICK_FIELD_INPUT,
  PICK_FIELD_LABEL,
  SQUAD_FIELD,
} from "./squad-dialog-field-classes";

const CONTENT =
  "gap-0 overflow-hidden bg-card p-0 shadow-[0_16px_40px_#00000088] sm:rounded-[14px] [&>button:last-child]:top-[27px] [&>button:last-child]:right-[21px] [&>button:last-child]:text-muted-foreground [&>button:last-child]:opacity-100";
const HEADER = "px-[21px] pt-[19px] pb-1";
const TITLE = "min-w-0 break-words font-bold text-[17px] tracking-normal";
const BODY = "flex flex-col px-[21px] pt-3.5 pb-[18px]";
const FOOTER = "gap-2 border-t bg-black/10 px-[21px] pb-[13px] sm:space-x-0";

/** Sections are padded 21px a side: 22px in the design, less the 1px dialog border. */
export const SQUAD_DIALOG = {
  content: `${CONTENT} rounded-[14px] sm:max-w-[437px]`,
  header: `${HEADER} gap-1.5 space-y-0`,
  titleRow: "flex items-center gap-2.5 pr-[26px]",
  title: `${TITLE} leading-[1.21]`,
  description: "text-[13px] leading-[1.45]",
  body: `${BODY} gap-3`,
  footer: `${FOOTER} items-center pt-[13px]`,
} as const;

export const PICK_DIALOG = {
  ...SQUAD_DIALOG,
  title: `${TITLE} leading-[1.33]`,
  body: `${BODY} gap-3.5`,
  field: SQUAD_FIELD,
  label: PICK_FIELD_LABEL,
  input: PICK_FIELD_INPUT,
} as const;

/** The skin dialogs size themselves per dialog, and keep the default header gap. */
export const SKIN_DIALOG = {
  ...SQUAD_DIALOG,
  content: CONTENT,
  header: HEADER,
  footer: `${FOOTER} pt-3.5`,
} as const;
