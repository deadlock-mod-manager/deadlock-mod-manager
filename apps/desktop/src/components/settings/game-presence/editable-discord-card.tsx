import type {
  DiscordActivity,
  PresenceSetup,
} from "@deadlock-mods/deadlock-discord-presence";
import { PencilSimpleIcon, PlusIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { CardPart } from "@/components/settings/game-presence/card-part";
import { PresenceArt } from "@/components/settings/game-presence/presence-art";
import { MAX_PRESENCE_BUTTONS } from "@/lib/game-presence/constants";
import { memberListLine } from "@/lib/game-presence/member-list";
import type { PresencePart } from "@/types/game-presence";

interface EditableDiscordCardProps {
  activity: DiscordActivity;
  setup: PresenceSetup;
  part: PresencePart;
  onSelect: (part: PresencePart) => void;
  onAddButton: () => void;
}

const SAMPLE_TIME = "01:24";

const EditMark = () => (
  <PencilSimpleIcon aria-hidden className='size-3.5 shrink-0 text-white/60' />
);

export const EditableDiscordCard = ({
  activity,
  setup,
  part,
  onSelect,
  onAddButton,
}: EditableDiscordCardProps) => {
  const { t } = useTranslation();
  const isImage = (slot: "large" | "small") =>
    part.kind === "image" && part.slot === slot;
  const [partySize, partyMax] = activity.partySize ?? [];

  return (
    <>
      <div className='rounded-[14px] bg-[#1e1f24] p-5 text-white shadow-sm'>
        <p className='mb-3.5 font-semibold text-[13px] leading-[17px]'>
          {t("gamePresence.card.playing")}
        </p>
        <div className='flex items-center gap-4'>
          <div className='relative size-[124px] shrink-0'>
            <CardPart
              className='size-[116px] rounded-[14px]'
              label={t("gamePresence.parts.largeImage")}
              onSelect={() => onSelect({ kind: "image", slot: "large" })}
              selected={isImage("large")}>
              {activity.largeImageKey && (
                <PresenceArt imageKey={activity.largeImageKey} />
              )}
            </CardPart>
            <CardPart
              className='absolute right-0 bottom-0 flex size-[42px] items-center justify-center rounded-full border-4 border-[#1e1f24] bg-[#1e1f24]'
              label={t("gamePresence.parts.smallImage")}
              onSelect={() => onSelect({ kind: "image", slot: "small" })}
              selected={isImage("small")}>
              {activity.smallImageKey ? (
                <PresenceArt imageKey={activity.smallImageKey} />
              ) : (
                <PlusIcon aria-hidden className='size-4 text-white/60' />
              )}
            </CardPart>
          </div>
          <div className='flex min-w-0 flex-1 flex-col gap-1'>
            <p className='px-2 py-0.5 font-semibold text-[15px] leading-[18px]'>
              Deadlock
            </p>
            {(["details", "state"] as const).map((field) => (
              <CardPart
                className='flex items-center justify-between gap-2 rounded-md px-2 py-1.5'
                key={field}
                label={t(`gamePresence.parts.${field}`)}
                onSelect={() => onSelect({ kind: "text", field })}
                selected={part.kind === "text" && part.field === field}>
                <span
                  className={
                    activity[field]
                      ? "truncate text-[13px] leading-[17px]"
                      : "truncate text-[13px] text-white/50 leading-[17px]"
                  }>
                  {activity[field] ?? t("gamePresence.emptyLine")}
                </span>
                <EditMark />
              </CardPart>
            ))}
            <p className='px-2 py-0.5 text-[13px] text-emerald-300 leading-[17px] tabular-nums'>
              {partySize === undefined
                ? SAMPLE_TIME
                : t("gamePresence.card.partyAndTime", {
                    size: partySize,
                    max: partyMax,
                    time: SAMPLE_TIME,
                  })}
            </p>
          </div>
        </div>
        <div className='mt-3.5 flex flex-col gap-2'>
          {setup.buttons.map((button, index) => (
            <CardPart
              className='flex h-9 items-center justify-center gap-2 rounded-lg bg-white/10 px-3'
              // Buttons have no identity besides their position on the card.
              // oxlint-disable-next-line react/no-array-index-key
              key={index}
              label={t("gamePresence.parts.button", { number: index + 1 })}
              onSelect={() => onSelect({ kind: "button", index })}
              selected={part.kind === "button" && part.index === index}>
              <span className='truncate font-semibold text-[13px]'>
                {button.label.trim() ||
                  t("gamePresence.parts.button", { number: index + 1 })}
              </span>
              <EditMark />
            </CardPart>
          ))}
          {setup.buttons.length < MAX_PRESENCE_BUTTONS && (
            <button
              className='flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/20 border-dashed text-[13px] text-white/70 outline-none transition-colors hover:border-white/60 hover:text-white focus-visible:ring-2 focus-visible:ring-ring'
              onClick={onAddButton}
              type='button'>
              <PlusIcon aria-hidden className='size-3.5' />
              {t("gamePresence.card.addButton")}
            </button>
          )}
        </div>
      </div>
      <CardPart
        className='flex items-center gap-2.5 rounded-[14px] bg-[#1e1f24] px-5 py-3 text-white'
        label={t("gamePresence.parts.memberList")}
        onSelect={() => onSelect({ kind: "memberList" })}
        selected={part.kind === "memberList"}>
        <span className='size-8 shrink-0 rounded-full bg-[#5865f2]' />
        <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
          <span className='font-medium text-[13px] leading-[17px]'>
            {t("gamePresence.card.you")}
          </span>
          <span className='truncate text-[11px] text-white/70 leading-[14px]'>
            {t("gamePresence.card.playingLine", {
              value: memberListLine(activity, activity.memberListText),
            })}
          </span>
        </span>
        <span className='shrink-0 text-[11px] text-white/50'>
          {t("gamePresence.card.inMemberList")}
        </span>
        <EditMark />
      </CardPart>
    </>
  );
};
