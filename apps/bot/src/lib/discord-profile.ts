import type { DiscordUser } from "@/types/discord-profile";

/** Discord reports discriminator "0" for migrated accounts; legacy `name#1234` names are not unique handles. */
export function discordUsername(user: DiscordUser): string | null {
  return user.discriminator === "0" ? user.username : null;
}
