import { Button } from "@deadlock-mods/ui/components/button";
import { Checkbox } from "@deadlock-mods/ui/components/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { Label } from "@deadlock-mods/ui/components/label";
import { Progress } from "@deadlock-mods/ui/components/progress";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import useAbout from "@/hooks/use-about";
import { useRecommendedStableVersion } from "@/hooks/use-nightly-advisory";
import useUpdateManager from "@/hooks/use-update-manager";
import { showAppUpdateError } from "@/lib/app-update-notifications";
import { AppUpdateError, UPDATE_CHANNEL_QUERY_KEY } from "@/lib/app-updates";
import {
  getDisplaySemver,
  getNightlyBuildDate,
} from "@/lib/app-version-display";
import {
  useNightlyAdvisoryDialog,
  wasNightlyAdvisoryDismissed,
} from "@/lib/nightly-advisory";
import { APP_UPDATE_TOAST_ID } from "@/lib/constants";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { setUpdateChannel } from "@/lib/tauri-commands";

export const NightlyAdvisoryDialog = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { version } = useAbout();
  const stableVersion = useNightlyAdvisoryDialog(
    (state) => state.stableVersion,
  );
  const show = useNightlyAdvisoryDialog((state) => state.show);
  const dismiss = useNightlyAdvisoryDialog((state) => state.dismiss);
  const recommendedStableVersion = useRecommendedStableVersion();
  const [acknowledged, setAcknowledged] = useState(false);
  const {
    checkForUpdates,
    updateAndRelaunch,
    isDownloading,
    isInstalling,
    downloadProgress,
  } = useUpdateManager();

  useEffect(() => {
    if (
      recommendedStableVersion &&
      !wasNightlyAdvisoryDismissed(recommendedStableVersion)
    ) {
      show(recommendedStableVersion);
    }
  }, [recommendedStableVersion, show]);

  const {
    mutate: switchToStable,
    isPending,
    error: switchError,
    reset: resetSwitch,
  } = useMutation({
    mutationFn: async () => {
      await setUpdateChannel("stable");
      queryClient.setQueryData(UPDATE_CHANNEL_QUERY_KEY, "stable");
      const update = await checkForUpdates();
      if (!update) {
        toast.info(t("nightlyAdvisory.noStableRelease"), {
          id: APP_UPDATE_TOAST_ID,
        });
        dismiss();
        return;
      }
      await updateAndRelaunch(update);
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      if (error instanceof AppUpdateError) {
        showAppUpdateError(error);
      } else {
        logger.withError(error).error("Failed to switch to the stable channel");
      }
    },
  });

  const buildDate = version ? getNightlyBuildDate(version) : undefined;
  const installed =
    version && buildDate
      ? t("nightlyAdvisory.installedNightly", {
          version: getDisplaySemver(version),
          date: buildDate.toLocaleDateString(i18n.language, {
            month: "short",
            day: "numeric",
          }),
        })
      : version;

  let switchLabel = t("nightlyAdvisory.switchToStable", {
    version: stableVersion,
  });
  if (isDownloading) {
    switchLabel = t("nightlyAdvisory.downloading", {
      progress: downloadProgress,
    });
  } else if (isPending) {
    switchLabel = t("nightlyAdvisory.checking", { version: stableVersion });
  }

  return (
    <Dialog open={stableVersion !== null}>
      <DialogContent className='max-w-[26rem] gap-5 [&>button:last-child]:hidden'>
        <DialogHeader className='gap-2 text-left'>
          <DialogTitle className='font-primary font-bold text-[1.65rem] leading-[1.15] tracking-tight'>
            {t("nightlyAdvisory.title")}
          </DialogTitle>
          <DialogDescription className='text-pretty'>
            {t("nightlyAdvisory.description")}
          </DialogDescription>
        </DialogHeader>
        <div className='space-y-3'>
          <dl className='grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-md bg-muted/50 px-4 py-3 text-sm'>
            <dt className='text-muted-foreground'>
              {t("nightlyAdvisory.installed")}
            </dt>
            <dd className='text-amber-500 tabular-nums'>{installed}</dd>
            <dt className='text-muted-foreground'>
              {t("nightlyAdvisory.recommended")}
            </dt>
            <dd className='tabular-nums'>
              {t("nightlyAdvisory.recommendedStable", {
                version: stableVersion,
              })}
            </dd>
          </dl>
          {isDownloading ? (
            <Progress
              aria-label={switchLabel}
              className='h-1'
              value={downloadProgress}
            />
          ) : (
            <p className='text-pretty text-muted-foreground text-xs leading-relaxed'>
              {t("nightlyAdvisory.switchNote", { version: stableVersion })}
            </p>
          )}
          {switchError && !(switchError instanceof AppUpdateError) && (
            <InlineMessage
              description={getErrorMessage(switchError)}
              title={t("settings.updateChannelChangeFailed")}
            />
          )}
        </div>
        <div className='flex items-start gap-2.5'>
          <Checkbox
            checked={acknowledged}
            className='mt-0.5'
            disabled={isPending}
            id='nightly-advisory-acknowledge'
            onCheckedChange={(checked) => setAcknowledged(checked === true)}
          />
          <Label
            className='cursor-pointer font-normal text-sm leading-snug'
            htmlFor='nightly-advisory-acknowledge'>
            {t("nightlyAdvisory.acknowledge")}
          </Label>
        </div>
        <DialogFooter>
          <Button
            disabled={isPending || !acknowledged}
            onClick={() => {
              setAcknowledged(false);
              resetSwitch();
              dismiss();
            }}
            variant='ghost'>
            {t("nightlyAdvisory.keepNightly")}
          </Button>
          <Button
            className='min-w-44 tabular-nums'
            disabled={isPending || isInstalling}
            onClick={() => switchToStable()}>
            {switchLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
