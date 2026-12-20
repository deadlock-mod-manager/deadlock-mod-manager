import {
  displayNameSchema,
  MAX_DISPLAY_NAME_LENGTH,
} from "@deadlock-mods/shared";

/** The local Steam persona name when it is usable, else `Player` and the end of the Steam ID. */
export const defaultDisplayName = (
  personaName: string | null | undefined,
  steamId: string,
): string => {
  const persona = displayNameSchema.safeParse(
    personaName?.trim().slice(0, MAX_DISPLAY_NAME_LENGTH),
  );
  return persona.success ? persona.data : `Player${steamId.slice(-4)}`;
};
