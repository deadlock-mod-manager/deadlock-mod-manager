import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import { Button } from "@deadlock-mods/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { platform } from "@tauri-apps/plugin-os";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { HintAnchor } from "@/components/feature-hints/hint-anchor";
import { SettingRow } from "@/components/settings/setting-row";
import { UpdateChannelNotes } from "@/components/settings/update-channel-notes";
import { InlineMessage } from "@/components/shared/inline-message";
import { UPDATE_CHANNEL_QUERY_KEY } from "@/lib/app-updates";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { setUpdateChannel } from "@/lib/tauri-commands";

const DESCRIPTION_ID = "settings-update-channel-description";
const NOTES_ID = "settings-update-channel-notes";

export const UpdateChannelSelect = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const markFeatureUsed = usePersistedStore((state) => state.markFeatureUsed);

  const { data: channel = "stable" } = useQuery({
    queryKey: UPDATE_CHANNEL_QUERY_KEY,
    queryFn: () => invoke<string>("get_update_channel"),
    staleTime: Infinity,
  });

  const changeChannel = useMutation({
    mutationFn: setUpdateChannel,
    onSuccess: (_data, newChannel) => {
      queryClient.setQueryData(UPDATE_CHANNEL_QUERY_KEY, newChannel);
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).error("Failed to change the update channel");
    },
  });

  const restart = useMutation({
    mutationFn: relaunch,
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).error("Failed to restart for the update channel");
    },
  });

  return (
    <SettingRow
      description={t("settings.updateChannelDescription")}
      descriptionId={DESCRIPTION_ID}
      notes={
        <>
          {changeChannel.isError && (
            <InlineMessage
              description={getErrorMessage(changeChannel.error)}
              title={t("settings.updateChannelChangeFailed")}
            />
          )}
          {changeChannel.isSuccess && (
            <div className='flex flex-wrap items-center gap-3'>
              <InlineMessage
                title={t("settings.updateChannelRestartRequired")}
                tone='note'
              />
              <Button
                disabled={restart.isPending}
                onClick={() => restart.mutate()}
                size='sm'
                variant='outline'>
                {t("update.restart")}
              </Button>
            </div>
          )}
          {restart.isError && (
            <InlineMessage
              description={getErrorMessage(restart.error)}
              title={t("settings.restartFailed")}
            />
          )}
          <UpdateChannelNotes
            id={NOTES_ID}
            windows={platform() === "windows"}
          />
        </>
      }
      title={t("settings.updateChannel")}>
      <Select
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (nextOpen) markFeatureUsed("nightly-channel");
        }}
        onValueChange={changeChannel.mutate}
        open={open}
        value={channel}>
        <HintAnchor
          align='end'
          eligible={channel === "stable"}
          hintId='nightly-channel'
          onShowMe={() => setOpen(true)}>
          <SelectTrigger
            aria-describedby={`${DESCRIPTION_ID} ${NOTES_ID}`}
            aria-label={t("settings.updateChannel")}
            className='w-40 normal-case'>
            <SelectValue />
          </SelectTrigger>
        </HintAnchor>
        <SelectContent>
          <SelectItem value='stable'>
            {t("settings.updateChannelStable")}
          </SelectItem>
          <SelectItem value='nightly'>
            {t("settings.updateChannelNightly")}
          </SelectItem>
        </SelectContent>
      </Select>
    </SettingRow>
  );
};
