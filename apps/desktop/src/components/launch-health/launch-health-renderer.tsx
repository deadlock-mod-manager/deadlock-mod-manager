import { toast } from "@deadlock-mods/ui/components/sonner";
import { LightningSlashIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useCrashCheck } from "@/hooks/use-crash-check";
import { openFindBrokenMod } from "@/lib/bisect/dialogs";
import { changedLibraryMods } from "@/lib/launch-health/changed-mods";
import { usePersistedStore } from "@/lib/store";
import { ChangedModCovers } from "./changed-mod-covers";
import { CrashCheckDialog } from "./crash-check-dialog";
import { formatUptime, summarizeChange } from "./format";

const toastIdFor = (sessionId: string) => `crash-check-${sessionId}`;

/**
 * The crash check, mounted once in app.tsx. Strong evidence opens the dialog
 * directly; weaker or older evidence shows a toast that opens it on Review.
 * Neither appears while Deadlock is running.
 */
export const LaunchHealthRenderer = () => {
  const { t } = useTranslation();
  const crashCheck = useCrashCheck();
  const { prompt, dismiss, openDialog } = crashCheck;
  const toastShownFor = useRef<string | null>(null);

  useEffect(() => {
    const sessionId = prompt?.report.sessionId ?? null;
    if (toastShownFor.current && toastShownFor.current !== sessionId) {
      toast.dismiss(toastIdFor(toastShownFor.current));
      toastShownFor.current = null;
    }
    if (
      !prompt ||
      prompt.decision.presentation !== "toast" ||
      toastShownFor.current === prompt.report.sessionId
    ) {
      return;
    }
    const { report, decision } = prompt;
    toastShownFor.current = report.sessionId;
    // Closing a toast that a newer session replaced must not end that session's
    // prompt.
    const acknowledge = () => {
      if (toastShownFor.current !== report.sessionId) return;
      toastShownFor.current = null;
      dismiss();
    };
    const likelyChange = decision.changes.at(0);
    const mods = changedLibraryMods(
      decision.changes,
      usePersistedStore.getState().localMods,
    );
    toast(
      t("launchHealth.toast.title", {
        duration: formatUptime(t, report.uptimeSecs ?? 0),
      }),
      {
        id: toastIdFor(report.sessionId),
        icon:
          mods.length > 0 ? (
            <ChangedModCovers mods={mods} />
          ) : (
            <LightningSlashIcon
              className='size-4 text-destructive'
              weight='duotone'
            />
          ),
        description: likelyChange && summarizeChange(t, likelyChange),
        duration: Number.POSITIVE_INFINITY,
        action: { label: t("launchHealth.toast.review"), onClick: openDialog },
        cancel: decision.modsLoaded
          ? {
              label: t("launchHealth.toast.findMod"),
              onClick: () => {
                acknowledge();
                openFindBrokenMod();
              },
            }
          : undefined,
        onDismiss: acknowledge,
        onAutoClose: acknowledge,
      },
    );
  }, [prompt, dismiss, openDialog, t]);

  if (!prompt) return null;
  return <CrashCheckDialog crashCheck={crashCheck} prompt={prompt} />;
};
