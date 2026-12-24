import type {
  DiscordActivity,
  PresenceSetup,
} from "@deadlock-mods/deadlock-discord-presence";
import { useTranslation } from "react-i18next";
import { ChoiceCard } from "@/components/settings/game-presence/choice-card";
import { InspectorHeader } from "@/components/settings/game-presence/inspector-header";
import { memberListLine } from "@/lib/game-presence/member-list";

interface MemberListInspectorProps {
  activity: DiscordActivity | undefined;
  setup: PresenceSetup;
  onChange: (setup: PresenceSetup) => void;
}

export const MemberListInspector = ({
  activity,
  setup,
  onChange,
}: MemberListInspectorProps) => {
  const { t } = useTranslation();
  return (
    <div className='flex flex-col gap-4'>
      <InspectorHeader title={t("gamePresence.parts.memberList")} />
      <p className='text-muted-foreground text-sm'>
        {t("gamePresence.memberList.description")}
      </p>
      <div className='flex flex-col gap-1.5'>
        {(["name", "details", "state"] as const).map((source) => (
          <ChoiceCard
            description={
              activity
                ? t("gamePresence.card.playingLine", {
                    value: memberListLine(activity, source),
                  })
                : ""
            }
            key={source}
            onSelect={() => onChange({ ...setup, memberListText: source })}
            selected={setup.memberListText === source}
            title={
              source === "name" ? "Deadlock" : t(`gamePresence.parts.${source}`)
            }
          />
        ))}
      </div>
    </div>
  );
};
