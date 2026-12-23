import type { GamePresencePreset } from "@/types/game-presence";
import {
  type PresencePresetFile,
  presencePresetFileSchema,
} from "@/lib/validation/presence-preset";

export const presetFileName = (name: string): string => {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "discord-status"}.json`;
};

export const serializePreset = ({
  name,
  setup,
}: GamePresencePreset): string => {
  const file: PresencePresetFile = presencePresetFileSchema.parse({
    type: "dmm-discord-preset",
    version: 1,
    name,
    setup,
  });
  return JSON.stringify(file, null, 2);
};

export const parsePreset = (text: string): PresencePresetFile =>
  presencePresetFileSchema.parse(JSON.parse(text));
