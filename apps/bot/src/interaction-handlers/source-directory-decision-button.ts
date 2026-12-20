import { ValidationError } from "@deadlock-mods/common";
import {
  db,
  type SourceDirectoryEntry,
  SourceDirectoryRepository,
} from "@deadlock-mods/database";
import {
  InteractionHandler,
  InteractionHandlerTypes,
} from "@sapphire/framework";
import {
  type ButtonInteraction,
  GuildMember,
  MessageFlags,
  type ModalSubmitInteraction,
} from "discord.js";
import { logger as mainLogger } from "@/lib/logger";
import {
  getRequiredRolesDisplay,
  hasReportModerationPermission,
} from "@/lib/permissions";
import {
  REASON_FIELD_ID,
  SOURCE_DECISION_LABELS,
} from "@/constants/source-directory";
import {
  buildDecidedEmbed,
  buildDecisionButtons,
  buildReasonModal,
  parseDecisionButtonId,
  reasonModalId,
  requiresReason,
} from "@/lib/source-directory-moderation";
import type { SourceDecision } from "@/types/source-directory";

const logger = mainLogger.child().withContext({
  service: "source-directory-decision",
});
const repository = new SourceDirectoryRepository(db);

const REASON_TIMEOUT_MS = 10 * 60 * 1000;

function canModerate(interaction: ButtonInteraction | ModalSubmitInteraction) {
  return hasReportModerationPermission(
    interaction.user,
    interaction.member instanceof GuildMember ? interaction.member : null,
  );
}

async function applyDecision(
  { action, entryId }: SourceDecision,
  moderatorId: string,
  reason: string | undefined,
): Promise<SourceDirectoryEntry | null> {
  if (action === "approve") return repository.approve(entryId);
  if (action === "hide") return repository.hide(entryId);
  if (!reason) throw new ValidationError("A removal reason is required");
  return action === "block"
    ? repository.removeAndBlock(entryId, reason, moderatorId)
    : repository.remove(entryId, reason);
}

export class SourceDirectoryDecisionButtonHandler extends InteractionHandler {
  public constructor(
    context: InteractionHandler.LoaderContext,
    options: InteractionHandler.Options,
  ) {
    super(context, {
      ...options,
      interactionHandlerType: InteractionHandlerTypes.Button,
    });
  }

  public override parse(interaction: ButtonInteraction) {
    const decision = parseDecisionButtonId(interaction.customId);
    return decision ? this.some(decision) : this.none();
  }

  public async run(interaction: ButtonInteraction, decision: SourceDecision) {
    if (!canModerate(interaction)) {
      return interaction.reply({
        content: `You don't have permission to moderate sources. Required: ${getRequiredRolesDisplay()}`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
    }

    if (!requiresReason(decision.action)) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      return this.decide(interaction, interaction, decision);
    }

    await interaction.showModal(buildReasonModal(decision));
    const modalId = reasonModalId(decision);
    const submission = await interaction
      .awaitModalSubmit({
        time: REASON_TIMEOUT_MS,
        filter: (modal) =>
          modal.customId === modalId && modal.user.id === interaction.user.id,
      })
      .catch(() => null);
    if (!submission) return;

    if (!canModerate(submission)) {
      return submission.reply({
        content: "You no longer have permission to moderate sources.",
        flags: MessageFlags.Ephemeral,
      });
    }
    await submission.deferReply({ flags: MessageFlags.Ephemeral });
    return this.decide(
      interaction,
      submission,
      decision,
      submission.fields.getTextInputValue(REASON_FIELD_ID).trim(),
    );
  }

  private async decide(
    button: ButtonInteraction,
    responder: ButtonInteraction | ModalSubmitInteraction,
    decision: SourceDecision,
    reason?: string,
  ) {
    const metadata = {
      ...decision,
      moderatorId: button.user.id,
      messageId: button.message.id,
      reason,
    };
    try {
      const entry = await applyDecision(decision, button.user.id, reason);
      if (!entry) {
        logger.withMetadata(metadata).warn("Source directory decision skipped");
        return responder.editReply(
          "This source no longer exists or was already removed.",
        );
      }

      const [original] = button.message.embeds;
      await button.message.edit({
        embeds: original
          ? [
              buildDecidedEmbed(
                original,
                entry,
                decision.action,
                button.user.id,
                reason,
              ),
            ]
          : undefined,
        components: [buildDecisionButtons(entry, true)],
        allowedMentions: { parse: [] },
      });

      logger
        .withMetadata({
          ...metadata,
          state: entry.state,
          reviewState: entry.reviewState,
          origin: entry.origin,
          sourceId: entry.sourceId,
        })
        .info("Source directory decision applied");
      return responder.editReply(`${SOURCE_DECISION_LABELS[decision.action]}.`);
    } catch (error) {
      logger
        .withError(error)
        .withMetadata(metadata)
        .error("Failed to apply source directory decision");
      return responder.editReply(
        error instanceof ValidationError
          ? error.message
          : "Could not apply the decision. Please try again later.",
      );
    }
  }
}
