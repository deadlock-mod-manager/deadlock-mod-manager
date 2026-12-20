import { z } from "zod";

export const discordUserSchema = z.object({
  id: z.string(),
  username: z.string(),
  discriminator: z.string(),
});

export type DiscordUser = z.infer<typeof discordUserSchema>;
