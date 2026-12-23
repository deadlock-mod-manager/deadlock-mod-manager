import { toast } from "@deadlock-mods/ui/components/sonner";
import { useTranslation } from "react-i18next";
import { usePrompt } from "@/components/providers/alert-dialog";
import type { PresenceDraft } from "@/hooks/use-presence-draft";
import { MAX_PRESET_NAME } from "@/lib/game-presence/constants";
import { usePersistedStore } from "@/lib/store";
import type { GamePresencePreset } from "@/types/game-presence";

/** Preset actions that ask for a name first. Blank or cancelled does nothing. */
export const usePresetNames = (draft: PresenceDraft) => {
  const { t } = useTranslation();
  const prompt = usePrompt();
  const updatePreset = usePersistedStore((s) => s.updateGamePresencePreset);

  const askName = async (title: string, defaultValue?: string) => {
    const name = await prompt({
      title,
      actionButton: t("common.save"),
      cancelButton: t("common.cancel"),
      defaultValue,
      inputProps: { maxLength: MAX_PRESET_NAME },
    });
    return name?.trim();
  };

  return {
    saveAsNew: async () => {
      const name = await askName(t("gamePresence.presets.nameTitle"));
      if (!name) return;
      draft.saveAsNew(name);
      toast.success(t("gamePresence.templatesSaved"));
    },
    rename: async (preset: GamePresencePreset) => {
      const name = await askName(
        t("gamePresence.presets.renameTitle"),
        preset.name,
      );
      if (name) updatePreset(preset.id, { name });
    },
  };
};
