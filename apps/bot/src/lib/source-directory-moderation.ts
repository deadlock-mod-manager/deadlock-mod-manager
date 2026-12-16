import type {
  SourceDirectoryEntry,
  SourceDirectoryEvent,
  SourceDirectoryReuploadMatch,
} from "@deadlock-mods/database";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Embed,
  EmbedBuilder,
  escapeMarkdown,
  LabelBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import {
  REASON_FIELD_ID,
  SOURCE_DECISION_BUTTON_PREFIX,
  SOURCE_REASON_MODAL_PREFIX,
  SOURCE_DECISION_ACTIONS,
  SOURCE_EVENT_TITLES,
  SOURCE_EVENT_COLORS,
  SOURCE_DECISION_LABELS,
} from "@/constants/source-directory";
import type {
  SourceDecisionAction,
  SourceDecision,
} from "@/types/source-directory";

function isDecisionAction(value: string): value is SourceDecisionAction {
  return SOURCE_DECISION_ACTIONS.some((action) => action === value);
}

export function requiresReason(action: SourceDecisionAction): boolean {
  return action === "remove" || action === "block";
}

export function decisionButtonId({ action, entryId }: SourceDecision): string {
  return `${SOURCE_DECISION_BUTTON_PREFIX}:${action}:${entryId}`;
}

export function reasonModalId({ action, entryId }: SourceDecision): string {
  return `${SOURCE_REASON_MODAL_PREFIX}:${action}:${entryId}`;
}

export function parseDecisionButtonId(customId: string): SourceDecision | null {
  const [prefix, action, entryId, ...rest] = customId.split(":");
  if (
    prefix !== SOURCE_DECISION_BUTTON_PREFIX ||
    !action ||
    !isDecisionAction(action) ||
    !entryId ||
    rest.length > 0
  ) {
    return null;
  }
  return { action, entryId };
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function gameBananaUrl({
  submissionType,
  submissionId,
}: SourceDirectoryReuploadMatch): string {
  const section = submissionType === "sound" ? "sounds" : "mods";
  return `https://gamebanana.com/${section}/${encodeURIComponent(submissionId)}`;
}

function formatVerified(entry: SourceDirectoryEntry): string {
  return entry.verifiedBy ? `Yes, by <@${entry.verifiedBy}>` : "No";
}

function formatState(entry: SourceDirectoryEntry): string {
  return entry.hiddenReason
    ? `${entry.state} (${entry.hiddenReason})`
    : entry.state;
}

export function buildSourceEmbed(
  entry: SourceDirectoryEntry,
  event?: SourceDirectoryEvent,
  matches: SourceDirectoryReuploadMatch[] = [],
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(
      truncate(
        event
          ? `${SOURCE_EVENT_TITLES[event.kind]}: ${entry.name ?? "Unnamed source"}`
          : (entry.name ?? "Unnamed source"),
        256,
      ),
    )
    .setURL(entry.descriptorUrl)
    .setColor(event ? SOURCE_EVENT_COLORS[event.kind] : 0x6b7280)
    .addFields(
      {
        name: "Descriptor",
        value: truncate(escapeMarkdown(entry.descriptorUrl), 1024),
      },
      { name: "Origin", value: truncate(entry.origin, 1024), inline: true },
      {
        name: "Source ID",
        value: entry.sourceId
          ? truncate(escapeMarkdown(entry.sourceId), 1024)
          : "Not fetched yet",
        inline: true,
      },
      entry.kind === "builder"
        ? { name: "Type", value: "Browser builder · protocol 1", inline: true }
        : { name: "Mods", value: String(entry.modCount), inline: true },
      { name: "State", value: formatState(entry), inline: true },
      { name: "Review", value: entry.reviewState, inline: true },
      { name: "Verified", value: formatVerified(entry), inline: true },
      { name: "Submitted via", value: entry.submittedVia, inline: true },
    )
    .setFooter({
      text: event
        ? `Entry ${entry.id}\nEvent ${event.id}`
        : `Entry ${entry.id}`,
    })
    .setTimestamp(event?.createdAt ?? entry.updatedAt ?? null);

  if (entry.description) {
    embed.setDescription(truncate(escapeMarkdown(entry.description), 1000));
  }
  if (matches.length > 0) {
    embed.addFields({
      name: "Matched GameBanana submissions",
      value: truncate(matches.map(gameBananaUrl).join("\n"), 1024),
    });
  }
  if (entry.removalReason) {
    embed.addFields({
      name: "Removal reason",
      value: truncate(escapeMarkdown(entry.removalReason), 1024),
    });
  }
  return embed;
}

export function buildDecisionButtons(
  entry: Pick<SourceDirectoryEntry, "id" | "sourceId">,
  disabled = false,
): ActionRowBuilder<ButtonBuilder> {
  const button = (
    action: SourceDecisionAction,
    label: string,
    style: ButtonStyle,
  ) =>
    new ButtonBuilder()
      .setCustomId(decisionButtonId({ action, entryId: entry.id }))
      .setLabel(label)
      .setStyle(style)
      .setDisabled(disabled);

  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    button("approve", "Approve", ButtonStyle.Success),
    button("hide", "Hide", ButtonStyle.Secondary),
    button("remove", "Remove", ButtonStyle.Danger),
    button("block", "Remove + block", ButtonStyle.Danger).setDisabled(
      disabled || !entry.sourceId,
    ),
  );
}

export function buildReasonModal(decision: SourceDecision): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(reasonModalId(decision))
    .setTitle(
      decision.action === "block" ? "Remove and block source" : "Remove source",
    )
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Reason")
        .setDescription("Stored with the removal and shown to moderators")
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId(REASON_FIELD_ID)
            .setStyle(TextInputStyle.Paragraph)
            .setMinLength(3)
            .setMaxLength(500)
            .setRequired(true),
        ),
    );
}

export function buildDecidedEmbed(
  original: Embed,
  entry: SourceDirectoryEntry,
  action: SourceDecisionAction,
  moderatorId: string,
  reason?: string,
): EmbedBuilder {
  const currentValues = new Map([
    ["State", formatState(entry)],
    ["Review", entry.reviewState],
    ["Verified", formatVerified(entry)],
  ]);
  const fields = original.fields.map(({ name, value, inline }) => ({
    name,
    value: currentValues.get(name) ?? value,
    inline,
  }));
  fields.push({
    name: "Decision",
    value: truncate(
      `${SOURCE_DECISION_LABELS[action]} by <@${moderatorId}>${
        reason ? `: ${escapeMarkdown(reason)}` : ""
      }`,
      1024,
    ),
    inline: false,
  });
  return EmbedBuilder.from(original).setColor(0x6b7280).setFields(fields);
}
