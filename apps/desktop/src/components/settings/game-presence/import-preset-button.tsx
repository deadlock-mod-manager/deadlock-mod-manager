import { Button } from "@deadlock-mods/ui/components/button";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { DownloadSimpleIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ImportPresetDialog } from "@/components/settings/game-presence/import-preset-dialog";
import { parsePreset } from "@/lib/game-presence/preset-file";
import logger from "@/lib/logger";
import type { PresencePresetFile } from "@/lib/validation/presence-preset";

export const ImportPresetButton = () => {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<PresencePresetFile | null>(null);
  const readFile = useMutation({
    mutationFn: async (file: File) => parsePreset(await file.text()),
    onSuccess: setPending,
    onError: (error) => {
      logger.withError(error).warn("Reading Discord preset failed");
      toast.error(t("gamePresence.presets.importFailed"), {
        description: t("gamePresence.presets.importFailedBody"),
      });
    },
    meta: { skipGlobalErrorHandler: true },
  });

  return (
    <>
      <input
        accept='.json,application/json'
        className='hidden'
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) readFile.mutate(file);
        }}
        ref={inputRef}
        type='file'
      />
      <Button
        icon={<DownloadSimpleIcon aria-hidden />}
        isLoading={readFile.isPending}
        onClick={() => inputRef.current?.click()}
        size='sm'
        variant='ghost'>
        {t("gamePresence.presets.import")}
      </Button>
      {pending && (
        <ImportPresetDialog onClose={() => setPending(null)} preset={pending} />
      )}
    </>
  );
};
