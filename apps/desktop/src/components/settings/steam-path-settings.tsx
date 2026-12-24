import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { FolderOpen } from "@deadlock-mods/ui/icons";
import { useMutation } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useTranslation } from "react-i18next";
import { MacBottlePathHint } from "@/components/settings/mac-bottle-path-hint";
import { SettingToggleRow } from "@/components/settings/setting-row";
import { InlineMessage } from "@/components/shared/inline-message";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";

const ERROR_ID = "steam-path-error";

export const SteamPathSettings = () => {
  const { t } = useTranslation();
  const useCustomSteamPath = usePersistedStore(
    (state) => state.useCustomSteamPath,
  );
  const steamPath = usePersistedStore((state) => state.steamPath);
  const setUseCustomSteamPath = usePersistedStore(
    (state) => state.setUseCustomSteamPath,
  );
  const setSteamPath = usePersistedStore((state) => state.setSteamPath);

  const toggleMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      if (enabled) {
        const { steamPath: currentSteamPath } = usePersistedStore.getState();
        if (!currentSteamPath) {
          return invoke<string>("find_steam_path");
        }
        return null;
      }

      await invoke("clear_steam_path");
      return null;
    },
    onSuccess: (path, enabled) => {
      if (enabled) {
        if (path) {
          setSteamPath(path);
        }
        setUseCustomSteamPath(true);
        return;
      }

      setUseCustomSteamPath(false);
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.errorOnly(error);
    },
  });

  const browseMutation = useMutation({
    mutationFn: async () => {
      const { steamPath: currentSteamPath } = usePersistedStore.getState();
      const selected = await open({
        directory: true,
        multiple: false,
        title: t("settings.steamPath"),
        defaultPath: currentSteamPath || undefined,
      });

      if (selected && typeof selected === "string") {
        return invoke<string>("set_steam_path", { path: selected });
      }

      return null;
    },
    onSuccess: (path) => {
      if (path) setSteamPath(path);
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.errorOnly(error);
    },
  });

  return (
    <div className='flex flex-col gap-4'>
      <SettingToggleRow
        checked={useCustomSteamPath}
        disabled={toggleMutation.isPending}
        id='toggle-custom-steam-path'
        notes={
          toggleMutation.isError && (
            <InlineMessage
              description={getErrorMessage(toggleMutation.error)}
              title={t("settings.steamPathToggleFailed")}
            />
          )
        }
        onCheckedChange={(enabled) => {
          browseMutation.reset();
          toggleMutation.mutate(enabled);
        }}
        title={t("settings.useCustomSteamPath")}
      />

      {!useCustomSteamPath ? (
        <p className='text-muted-foreground text-sm'>
          {t("settings.steamPathAutoDetected")}
        </p>
      ) : (
        <div className='space-y-2'>
          <Label className='font-bold text-sm' htmlFor='steam-path'>
            {t("settings.currentSteamPath")}
          </Label>
          <div className='flex gap-2'>
            <Input
              aria-describedby={browseMutation.isError ? ERROR_ID : undefined}
              aria-invalid={browseMutation.isError}
              className='flex-1 font-mono text-sm'
              id='steam-path'
              placeholder={t("settings.browseSteamPath")}
              readOnly
              value={steamPath}
            />
            <Button
              disabled={browseMutation.isPending}
              onClick={() => browseMutation.mutate()}
              size='icon'
              title={t("settings.browseSteamPath")}
              variant='outline'>
              <FolderOpen className='h-4 w-4' />
            </Button>
          </div>
          {browseMutation.isError && (
            <InlineMessage
              description={getErrorMessage(browseMutation.error)}
              id={ERROR_ID}
              title={t("settings.invalidSteamPath")}
            />
          )}
          <MacBottlePathHint />
        </div>
      )}
    </div>
  );
};
