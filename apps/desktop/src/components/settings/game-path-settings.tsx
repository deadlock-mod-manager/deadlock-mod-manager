import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { FolderOpen, RefreshCw } from "@deadlock-mods/ui/icons";
import { useMutation } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useTranslation } from "react-i18next";
import { MacBottlePathHint } from "@/components/settings/mac-bottle-path-hint";
import { InlineMessage } from "@/components/shared/inline-message";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";

const ERROR_ID = "game-path-error";

export const GamePathSettings = () => {
  const { t } = useTranslation();
  const gamePath = usePersistedStore((state) => state.gamePath);
  const setGamePath = usePersistedStore((state) => state.setGamePath);

  const browse = useMutation({
    mutationFn: async () => {
      const selected = await open({
        directory: true,
        multiple: false,
        title: t("settings.gamePath"),
        defaultPath: gamePath || undefined,
      });

      if (selected) {
        setGamePath(await invoke<string>("set_game_path", { path: selected }));
      }
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => logger.errorOnly(error),
  });

  const autoDetect = useMutation({
    mutationFn: async () => setGamePath(await invoke<string>("find_game_path")),
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => logger.errorOnly(error),
  });

  const isPending = browse.isPending || autoDetect.isPending;
  const error = browse.isError
    ? t("settings.invalidGamePath")
    : autoDetect.isError
      ? t("settings.gamePathNotFound")
      : undefined;

  return (
    <div className='flex flex-col gap-4'>
      <div className='space-y-2'>
        <Label className='font-bold text-sm' htmlFor='game-path'>
          {t("settings.currentGamePath")}
        </Label>
        <div className='flex gap-2'>
          <Input
            aria-describedby={error ? ERROR_ID : undefined}
            aria-invalid={error !== undefined}
            className='flex-1 font-mono text-sm'
            id='game-path'
            readOnly
            value={gamePath || t("settings.autoDetectGamePath")}
          />
          <Button
            disabled={isPending}
            onClick={() => {
              autoDetect.reset();
              browse.mutate();
            }}
            size='icon'
            title={t("settings.browseGamePath")}
            variant='outline'>
            <FolderOpen className='h-4 w-4' />
          </Button>
          <Button
            disabled={isPending}
            onClick={() => {
              browse.reset();
              autoDetect.mutate();
            }}
            size='icon'
            title={t("settings.autoDetectGamePath")}
            variant='outline'>
            <RefreshCw
              className={`h-4 w-4 ${autoDetect.isPending ? "animate-spin" : ""}`}
            />
          </Button>
        </div>
        {error && <InlineMessage id={ERROR_ID} title={error} />}
        <MacBottlePathHint />
      </div>
    </div>
  );
};
