import type { PresenceSetup } from "@deadlock-mods/deadlock-discord-presence";
import { useTranslation } from "react-i18next";
import { InspectorHeader } from "@/components/settings/game-presence/inspector-header";
import { TemplateInput } from "@/components/settings/game-presence/template-input";
import { usePresencePreview } from "@/hooks/use-presence-preview";
import {
  scopedSettings,
  updateScopedSettings,
} from "@/lib/game-presence/setup";
import type { PresenceScope } from "@/types/game-presence";

interface TextInspectorProps {
  field: "details" | "state";
  setup: PresenceSetup;
  scope: PresenceScope;
  onChange: (setup: PresenceSetup) => void;
}

export const TextInspector = ({
  field,
  setup,
  scope,
  onChange,
}: TextInspectorProps) => {
  const { t } = useTranslation();
  const withText = (text: string) =>
    updateScopedSettings(setup, scope, { [field]: text });
  const { data: fallback } = usePresencePreview(withText(""), scope);

  return (
    <div className='flex flex-col gap-4'>
      <InspectorHeader
        onUseDefault={() => onChange(withText(""))}
        title={t(`gamePresence.parts.${field}`)}
      />
      <TemplateInput
        fallback={fallback?.[field]}
        label={t("gamePresence.text")}
        onChange={(text) => onChange(withText(text))}
        value={scopedSettings(setup, scope)[field]}
      />
    </div>
  );
};
