import { toast } from "@deadlock-mods/ui/components/sonner";
import { listen } from "@tauri-apps/api/event";
import type { TFunction } from "i18next";
import { analyzeLocalAddons } from "@/lib/tauri-commands";
import type { AddonAnalysisProgress } from "@/types/mods";

export const ANALYSIS_TOAST_ID = "addon-analysis";

const describe = (
  { currentFile, filesFound, step }: AddonAnalysisProgress,
  t: TFunction,
) =>
  currentFile && filesFound
    ? t("addons.progressDetails.currentFile", {
        current: currentFile,
        total: filesFound,
      })
    : t(`addons.progress.${step}`);

/**
 * Follows one analysis in a toast, whichever page is open. The caller replaces
 * the toast with the outcome, so it listens only until the analysis returns.
 */
export const analyzeWithProgressToast = async (
  profileFolder: string | null,
  t: TFunction,
) => {
  const stopListening = await listen<AddonAnalysisProgress>(
    "addon-analysis-progress",
    ({ payload }) => {
      if (payload.step === "complete") return;
      toast.loading(t("addons.analyzingLocal"), {
        id: ANALYSIS_TOAST_ID,
        description: describe(payload, t),
        progress: payload.totalProgress / 100,
      });
    },
  );
  try {
    return await analyzeLocalAddons(profileFolder);
  } finally {
    stopListening();
  }
};
