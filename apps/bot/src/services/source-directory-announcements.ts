import { createHash } from "node:crypto";
import { db, SourceDirectoryRepository } from "@deadlock-mods/database";
import type { Client } from "discord.js";
import { logger as mainLogger } from "@/lib/logger";
import {
  buildDecisionButtons,
  buildSourceEmbed,
} from "@/lib/source-directory-moderation";

const logger = mainLogger.child().withContext({
  service: "source-directory-announcements",
});
const repository = new SourceDirectoryRepository(db);

const EVENTS_PER_RUN = 10;
const DISCORD_NONCE_LENGTH = 25;

// With enforceNonce, Discord returns the earlier message for a repeated nonce
// within a few minutes, so a retry after a failed database write, or an
// overlapping run, cannot double-post.
function eventNonce(eventId: string): string {
  return createHash("sha256")
    .update(eventId)
    .digest("base64url")
    .slice(0, DISCORD_NONCE_LENGTH);
}

export async function announceSourceDirectoryEvents(
  client: Client<true>,
  channelId: string,
): Promise<void> {
  const pending = await repository.listUnannouncedEvents(EVENTS_PER_RUN);
  if (pending.length === 0) return;

  const channel = await client.channels.fetch(channelId);
  if (!channel?.isSendable()) {
    logger
      .withMetadata({ channelId })
      .error("Source directory moderation channel is not sendable");
    return;
  }

  let announced = 0;
  for (const { event, entry } of pending) {
    try {
      const matches =
        event.kind === "reupload_match"
          ? await repository.findReuploadMatches(entry.id)
          : [];
      const message = await channel.send({
        embeds: [buildSourceEmbed(entry, event, matches)],
        components: [buildDecisionButtons(entry)],
        allowedMentions: { parse: [] },
        nonce: eventNonce(event.id),
        enforceNonce: true,
      });
      await repository.markEventAnnounced(event.id, message.id);
      announced++;
    } catch (error) {
      logger
        .withError(error)
        .withMetadata({
          eventId: event.id,
          entryId: entry.id,
          kind: event.kind,
          channelId,
        })
        .error("Failed to announce source directory event");
    }
  }

  logger
    .withMetadata({ channelId, pending: pending.length, announced })
    .info("Announced source directory events");
}
