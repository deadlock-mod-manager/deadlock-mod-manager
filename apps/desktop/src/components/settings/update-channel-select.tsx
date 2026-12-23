import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { platform } from "@tauri-apps/plugin-os";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { HintAnchor } from "@/components/feature-hints/hint-anchor";
import { SettingRow } from "@/components/settings/setting-row";
import { UpdateChannelNotes } from "@/components/settings/update-channel-notes";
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

  const { mutate: setChannel } = useMutation({
    mutationFn: setUpdateChannel,
    onSuccess: (_data, newChannel) => {
      queryClient.setQueryData(UPDATE_CHANNEL_QUERY_KEY, newChannel);
      toast.info(t("settings.updateChannelRestartRequired"));
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).error("Failed to change the update channel");
      toast.error(t("settings.updateChannelChangeFailed"), {
        description: getErrorMessage(error),
      });
    },
  });

  return (
    <SettingRow
      description={t("settings.updateChannelDescription")}
      descriptionId={DESCRIPTION_ID}
      notes={
        <UpdateChannelNotes id={NOTES_ID} windows={platform() === "windows"} />
      }
      title={t("settings.updateChannel")}>
      <Select
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (nextOpen) markFeatureUsed("nightly-channel");
        }}
        onValueChange={setChannel}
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
