import { ValidationError } from "@deadlock-mods/common/client-errors";
import { profileSchema } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@deadlock-mods/ui/components/dialog";
import { Input } from "@deadlock-mods/ui/components/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { CheckIcon, CopyIcon, ShareNetworkIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { useAnalyticsContext } from "@/contexts/analytics-context";
import useAbout from "@/hooks/use-about";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { useHardwareId } from "@/hooks/use-hardware-id";
import { shareProfile } from "@/lib/api-client";
import logger from "@/lib/logger";
import { serializeEnabledProfileMods } from "@/lib/profiles/serialize-profile-mods";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export const ProfileShareDialog = () => {
  const { hardwareId } = useHardwareId();
  const { version } = useAbout();
  const { t } = useTranslation();
  const { analytics } = useAnalyticsContext();
  const localMods = usePersistedStore((state) => state.localMods);
  const { copy, copied, failed: copyFailed } = useCopyToClipboard();

  const activeProfile = usePersistedStore(
    (state) => state.profiles[state.activeProfileId],
  );
  const { mods: enabledMods, loadOrder } = serializeEnabledProfileMods(
    activeProfile ?? { enabledMods: {} },
    localMods,
  );

  const share = useMutation({
    meta: { skipGlobalErrorHandler: true },
    mutationFn: async (params: { hardwareId: string; version: string }) => {
      logger
        .withMetadata({
          enabledModsCount: enabledMods.length,
          enabledMods: enabledMods.map((mod) => ({
            remoteId: mod.remoteId,
            hasFileTree: !!mod.fileTree,
            hasSelectedDownloads: !!mod.selectedDownloads?.length,
          })),
        })
        .info("Sharing profile");

      const profile = profileSchema.safeParse({
        version: "3",
        payload: {
          mods: enabledMods,
          loadOrder,
        },
      });
      if (!profile.success) {
        throw new ValidationError("Invalid profile", profile.error);
      }

      return shareProfile(
        params.hardwareId,
        activeProfile?.name ?? "",
        params.version,
        profile.data,
      );
    },
    onError(error) {
      logger.withError(error).error("Failed to share profile");
    },
    onSuccess(data) {
      if (data?.id) {
        analytics.trackProfileShared(data.id, enabledMods.length, "link");
      }
    },
  });
  const profileId = share.data?.id;

  const onSubmit = () => {
    if (!hardwareId || !version) return;
    if (enabledMods.length === 0) {
      share.reset();
      return;
    }
    share.mutate({ hardwareId, version });
  };

  return (
    <Dialog>
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <button
              aria-label={t("profiles.share")}
              className='group/share relative flex h-full shrink-0 items-center justify-center rounded-r-md px-2 text-muted-foreground transition-colors duration-150 hover:bg-primary/[0.06] hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50'
              disabled={!hardwareId || !version || share.isPending}
              onClick={onSubmit}
              type='button'>
              <ShareNetworkIcon
                className={cn(
                  "size-3.5 transition-transform duration-200 group-hover/share:-translate-y-px",
                  share.isPending && "animate-pulse",
                )}
              />
            </button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent side='bottom' sideOffset={8}>
          <p>{t("profiles.share")}</p>
        </TooltipContent>
      </Tooltip>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("profiles.share")}</DialogTitle>
        </DialogHeader>

        {enabledMods.length === 0 ? (
          <InlineMessage title={t("profiles.shareNoMods")} tone='note' />
        ) : share.isError ? (
          <InlineMessage title={t("profiles.shareError")} />
        ) : (
          <div className='space-y-4'>
            <p className='text-sm font-medium text-muted-foreground'>
              {t("profiles.shareInstructions")}
            </p>
            <div className='space-y-2'>
              <div className='flex gap-2'>
                <Input
                  id='profile-id'
                  value={profileId ?? "-"}
                  readOnly
                  className='font-mono text-sm'
                />
                <Button
                  variant='outline'
                  disabled={!profileId}
                  icon={copied ? <CheckIcon /> : <CopyIcon />}
                  onClick={() => profileId && copy(profileId)}>
                  {copied ? t("common.copied") : t("common.copy")}
                </Button>
              </div>
              {copyFailed && (
                <InlineMessage title={t("profiles.profileIdCopyError")} />
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
