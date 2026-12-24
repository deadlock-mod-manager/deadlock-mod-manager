import { Button } from "@deadlock-mods/ui/components/button";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { ExportIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "@/lib/errors";
import {
  presetFileName,
  serializePreset,
} from "@/lib/game-presence/preset-file";
import logger from "@/lib/logger";
import type { GamePresencePreset } from "@/types/game-presence";

interface ExportPresetButtonProps {
  /** The saved preset, or nothing while there are unsaved changes. */
  preset: GamePresencePreset | undefined;
}

export const ExportPresetButton = ({ preset }: ExportPresetButtonProps) => {
  const { t } = useTranslation();
  const exportPreset = useMutation({
    mutationFn: async (chosen: GamePresencePreset) => {
      const path = await saveDialog({
        defaultPath: presetFileName(chosen.name),
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (path === null) return false;
      await writeTextFile(path, serializePreset(chosen));
      return true;
    },
    onSuccess: (saved) => {
      if (saved) toast.success(t("gamePresence.presets.exported"));
    },
    onError: (error) => {
      logger.withError(error).warn("Exporting Discord preset failed");
      toast.error(t("gamePresence.presets.exportFailed"), {
        description: getErrorMessage(error),
      });
    },
    meta: { skipGlobalErrorHandler: true },
  });

  return (
    // The title sits outside the button because disabled buttons ignore the pointer.
    <span
      title={preset ? undefined : t("gamePresence.presets.exportNeedsPreset")}>
      <Button
        disabled={!preset}
        icon={<ExportIcon aria-hidden />}
        isLoading={exportPreset.isPending}
        onClick={() => preset && exportPreset.mutate(preset)}
        size='sm'
        variant='ghost'>
        {t("gamePresence.presets.export")}
      </Button>
    </span>
  );
};
