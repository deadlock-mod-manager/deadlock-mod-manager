import { toast } from "@deadlock-mods/ui/components/sonner";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

const REAPPLY_FAILED_EVENT = "performance-config-reapply-failed";
const TOAST_ID = "performance-config-reapply-failed";

/**
 * A launch puts the chosen config back into gameinfo.gi when an update or a
 * reset removed it. When that fails the game still starts, without the config.
 */
export const ReapplyFailedListener = () => {
  const { t } = useTranslation();

  useEffect(() => {
    let disposed = false;
    let unlisten: UnlistenFn | undefined;
    void listen<string>(REAPPLY_FAILED_EVENT, (event) => {
      toast.error(t("performance.reapplyFailed.title"), {
        id: TOAST_ID,
        description: t("performance.reapplyFailed.description", {
          reason: event.payload,
        }),
        duration: Number.POSITIVE_INFINITY,
      });
    }).then((stop) => {
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [t]);

  return null;
};
