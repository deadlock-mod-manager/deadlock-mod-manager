import { z } from "zod";
import {
  MAX_BUTTON_LABEL,
  MAX_PRESENCE_BUTTONS,
  MAX_PRESET_NAME,
  MAX_TEMPLATE_LENGTH,
} from "@/lib/game-presence/constants";
import { isButtonLink, isImageLink } from "@/lib/game-presence/setup";

const templateSchema = z.string().max(MAX_TEMPLATE_LENGTH);

const imageSchema = z.discriminatedUnion("source", [
  z.object({ source: z.literal("default") }),
  z.object({ source: z.literal("hero") }),
  z.object({ source: z.literal("logo") }),
  z.object({ source: z.literal("none") }),
  z.object({ source: z.literal("link"), url: z.string().refine(isImageLink) }),
]);

const phaseSchema = z.object({
  details: templateSchema,
  state: templateSchema,
  largeImage: imageSchema,
  largeText: templateSchema,
  smallImage: imageSchema,
  smallText: templateSchema,
});

const phasesSchema = z.object({
  mainMenu: phaseSchema,
  soloHideout: phaseSchema,
  partyHideout: phaseSchema,
  inQueue: phaseSchema,
  soloMatch: phaseSchema,
  partyMatch: phaseSchema,
  postMatch: phaseSchema,
  spectating: phaseSchema,
});

export const presencePresetFileSchema = z.object({
  type: z.literal("dmm-discord-preset"),
  version: z.literal(1),
  name: z.string().trim().min(1).max(MAX_PRESET_NAME),
  setup: z.object({
    phases: phasesSchema,
    heroOverrides: z.record(z.string().max(64), phasesSchema),
    buttons: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(MAX_BUTTON_LABEL),
          url: z.string().refine(isButtonLink),
        }),
      )
      .max(MAX_PRESENCE_BUTTONS),
    memberListText: z.enum(["name", "details", "state"]),
  }),
});

export type PresencePresetFile = z.infer<typeof presencePresetFileSchema>;
