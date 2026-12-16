import { parsePublicHttpsUrl } from "@deadlock-mods/common/public-network";
import { db, SourceDirectoryRepository } from "@deadlock-mods/database";
import { Command } from "@sapphire/framework";
import {
  escapeMarkdown,
  GuildMember,
  MessageFlags,
  type SlashCommandStringOption,
} from "discord.js";
import { logger as mainLogger } from "../lib/logger";
import {
  getRequiredRolesDisplay,
  hasReportModerationPermission,
} from "../lib/permissions";
import { buildSourceEmbed } from "../lib/source-directory-moderation";

const logger = mainLogger.child().withContext({ service: "sources-command" });
const repository = new SourceDirectoryRepository(db);

const ENTRY_ID_PREFIX = "source_dir_";

const removedEntries = (count: number) =>
  count === 1 ? "1 removed entry" : `${count} removed entries`;

const unblockedEntriesMessage = ({
  pending,
  hidden,
}: {
  pending: number;
  hidden: number;
}) => {
  if (pending === 0 && hidden === 0) {
    return "It can be submitted or pinged again.";
  }
  const parts: string[] = [];
  if (pending > 0) {
    parts.push(
      `Returned ${removedEntries(pending)} to pending for a fresh check before listing.`,
    );
  }
  if (hidden > 0) {
    parts.push(
      `Returned ${removedEntries(hidden)} to hidden because their files match GameBanana mods; approve them from the new re-upload alert to list them.`,
    );
  }
  return parts.join(" ");
};

const entryOption = (option: SlashCommandStringOption) =>
  option
    .setName("entry")
    .setDescription("Descriptor URL or directory entry ID")
    .setMaxLength(2048)
    .setRequired(true);

export class SourcesCommand extends Command {
  constructor(context: Command.LoaderContext, options: Command.Options) {
    super(context, { ...options });
  }

  override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) =>
      builder
        .setName("sources")
        .setDescription("Moderate the mod source directory")
        .addSubcommand((subcommand) =>
          subcommand
            .setName("submit")
            .setDescription("Submit a source descriptor URL to the directory")
            .addStringOption((option) =>
              option
                .setName("url")
                .setDescription("HTTPS URL of the source descriptor")
                .setMaxLength(2048)
                .setRequired(true),
            ),
        )
        .addSubcommand((subcommand) =>
          subcommand
            .setName("unblock")
            .setDescription("Allow a blocked source to be listed again")
            .addStringOption((option) =>
              option
                .setName("origin")
                .setDescription("Source origin, such as https://mods.example")
                .setRequired(true),
            )
            .addStringOption((option) =>
              option
                .setName("source_id")
                .setDescription("Source ID declared in the descriptor")
                .setRequired(true),
            ),
        )
        .addSubcommand((subcommand) =>
          subcommand
            .setName("info")
            .setDescription("Show a directory entry")
            .addStringOption(entryOption),
        )
        .addSubcommand((subcommand) =>
          subcommand
            .setName("verify")
            .setDescription("Show the Verified badge on a source in the app")
            .addStringOption(entryOption),
        )
        .addSubcommand((subcommand) =>
          subcommand
            .setName("unverify")
            .setDescription("Remove the Verified badge from a source")
            .addStringOption(entryOption),
        ),
    );
  }

  override async chatInputRun(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const subcommand = interaction.options.getSubcommand();
    const member =
      interaction.member instanceof GuildMember ? interaction.member : null;

    const allowed =
      subcommand === "submit"
        ? member?.permissions.has("Administrator") === true
        : hasReportModerationPermission(interaction.user, member);
    if (!allowed) {
      return interaction.reply({
        content:
          subcommand === "submit"
            ? "Only server administrators can submit sources."
            : `You don't have permission to moderate sources. Required: ${getRequiredRolesDisplay()}`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      if (subcommand === "submit") return await this.submit(interaction);
      if (subcommand === "unblock") return await this.unblock(interaction);
      if (subcommand === "verify" || subcommand === "unverify") {
        return await this.setVerified(interaction, subcommand === "verify");
      }
      return await this.info(interaction);
    } catch (error) {
      logger
        .withError(error)
        .withMetadata({ userId: interaction.user.id, subcommand })
        .error("Source directory command failed");
      return interaction.editReply({
        content: "Could not complete the request. Please try again later.",
        allowedMentions: { parse: [] },
      });
    }
  }

  private async submit(interaction: Command.ChatInputCommandInteraction) {
    const url = parsePublicHttpsUrl(
      interaction.options.getString("url", true).trim(),
    );
    if (url.isErr()) {
      return interaction.editReply({
        content: url.error.reason,
        allowedMentions: { parse: [] },
      });
    }
    const { entry, created } = await repository.findOrCreate({
      descriptorUrl: url.value.href,
      origin: url.value.origin,
      submittedVia: "discord",
    });
    logger
      .withMetadata({
        userId: interaction.user.id,
        entryId: entry.id,
        descriptorUrl: entry.descriptorUrl,
        created,
        state: entry.state,
      })
      .info("Source submitted to the directory from Discord");

    return interaction.editReply({
      content: created
        ? "Submitted as pending. The API checks it shortly; run `/sources info` to see the result."
        : `Already in the directory, state **${entry.state}**, review **${entry.reviewState}**.`,
      embeds: [buildSourceEmbed(entry)],
      allowedMentions: { parse: [] },
    });
  }

  private async unblock(interaction: Command.ChatInputCommandInteraction) {
    const origin = interaction.options.getString("origin", true).trim();
    const sourceId = interaction.options.getString("source_id", true).trim();
    const unblocked = await repository.unblock(origin, sourceId);
    logger
      .withMetadata({
        userId: interaction.user.id,
        origin,
        sourceId,
        unblocked: unblocked !== null,
        pending: unblocked?.pending ?? 0,
        hidden: unblocked?.hidden ?? 0,
      })
      .info("Source directory unblock requested");

    const label = `\`${escapeMarkdown(sourceId)}\` on ${escapeMarkdown(origin)}`;
    return interaction.editReply({
      content: unblocked
        ? `Unblocked ${label}. ${unblockedEntriesMessage(unblocked)}`
        : `No block found for ${label}.`,
      allowedMentions: { parse: [] },
    });
  }

  private async info(interaction: Command.ChatInputCommandInteraction) {
    const input = interaction.options.getString("entry", true).trim();
    const entry = await this.findEntry(input);
    if (!entry) {
      return interaction.editReply("No directory entry matches that input.");
    }

    const block = entry.sourceId
      ? await repository.findBlock(entry.origin, entry.sourceId)
      : null;
    return interaction.editReply({
      content: block
        ? `Blocked${block.reason ? `: ${escapeMarkdown(block.reason)}` : ""}`
        : undefined,
      embeds: [buildSourceEmbed(entry)],
      allowedMentions: { parse: [] },
    });
  }

  private async setVerified(
    interaction: Command.ChatInputCommandInteraction,
    verified: boolean,
  ) {
    const input = interaction.options.getString("entry", true).trim();
    const found = await this.findEntry(input);
    const entry =
      found &&
      (await repository.setVerified(
        found.id,
        verified ? interaction.user.id : null,
      ));
    if (!entry) {
      return interaction.editReply(
        "No directory entry matches that input, or it was removed.",
      );
    }
    logger
      .withMetadata({
        userId: interaction.user.id,
        entryId: entry.id,
        verified,
      })
      .info("Source directory verification changed");
    return interaction.editReply({
      content: verified
        ? "Verified. The app shows the Verified badge on this source."
        : "Unverified. The app no longer shows the Verified badge on this source.",
      embeds: [buildSourceEmbed(entry)],
      allowedMentions: { parse: [] },
    });
  }

  private async findEntry(input: string) {
    if (input.startsWith(ENTRY_ID_PREFIX)) return repository.findById(input);
    const url = parsePublicHttpsUrl(input);
    return url.isOk() ? repository.findByDescriptorUrl(url.value.href) : null;
  }
}
