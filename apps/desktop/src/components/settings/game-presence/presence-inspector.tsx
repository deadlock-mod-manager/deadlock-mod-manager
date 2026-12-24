import type {
  DiscordActivity,
  PresenceSetup,
} from "@deadlock-mods/deadlock-discord-presence";
import { ButtonInspector } from "@/components/settings/game-presence/button-inspector";
import { ImageInspector } from "@/components/settings/game-presence/image-inspector";
import { MemberListInspector } from "@/components/settings/game-presence/member-list-inspector";
import { TextInspector } from "@/components/settings/game-presence/text-inspector";
import type { PresencePart, PresenceScope } from "@/types/game-presence";

interface PresenceInspectorProps {
  activity: DiscordActivity | undefined;
  setup: PresenceSetup;
  scope: PresenceScope;
  part: PresencePart;
  onChange: (setup: PresenceSetup) => void;
  onSelect: (part: PresencePart) => void;
}

export const PresenceInspector = ({
  activity,
  setup,
  scope,
  part,
  onChange,
  onSelect,
}: PresenceInspectorProps) => {
  switch (part.kind) {
    case "text":
      return (
        <TextInspector
          field={part.field}
          onChange={onChange}
          scope={scope}
          setup={setup}
        />
      );
    case "button":
      return (
        <ButtonInspector
          index={part.index}
          onChange={onChange}
          onRemoved={() => onSelect({ kind: "image", slot: "large" })}
          setup={setup}
        />
      );
    case "memberList":
      return (
        <MemberListInspector
          activity={activity}
          onChange={onChange}
          setup={setup}
        />
      );
    case "image":
      return (
        <ImageInspector
          key={`${scope.phase}-${scope.heroCodename}-${part.slot}`}
          onChange={onChange}
          scope={scope}
          setup={setup}
          slot={part.slot}
        />
      );
  }
};
