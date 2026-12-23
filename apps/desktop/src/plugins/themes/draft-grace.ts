import { toast } from "@deadlock-mods/ui/components/sonner";
import type { TFunction } from "i18next";
import { usePersistedStore } from "@/lib/store";
import { selectThemeSettings } from "@/lib/store/selectors";

const DRAFT_GRACE_MS = 15_000;
const DRAFT_TOAST_ID = "theme-draft";

// Outlives the settings page, so leaving it and coming back keeps one timer.
let stopWaiting: (() => void) | null = null;

const updateDraft = (keep: boolean) => {
  const state = usePersistedStore.getState();
  const settings = selectThemeSettings(state);
  if (settings?.activeTheme !== "custom") return;
  state.setPluginSettings("themes", {
    ...settings,
    activeTheme: keep ? "custom" : settings.previousActiveTheme,
    previousActiveTheme: undefined,
  });
};

/** Asks whether to keep the applied draft, and turns it off when nobody answers. */
export const startDraftGrace = (t: TFunction) => {
  stopWaiting?.();

  const timer = setTimeout(() => {
    stopWaiting?.();
    updateDraft(false);
    toast.info(t("plugins.themes.draftReverted"), { id: DRAFT_TOAST_ID });
  }, DRAFT_GRACE_MS);
  // Turning the draft off or picking another theme answers the question too.
  const unsubscribe = usePersistedStore.subscribe((state) => {
    if (selectThemeSettings(state)?.activeTheme === "custom") return;
    stopWaiting?.();
    toast.dismiss(DRAFT_TOAST_ID);
  });
  stopWaiting = () => {
    clearTimeout(timer);
    unsubscribe();
    stopWaiting = null;
  };

  toast(t("plugins.themes.draftQuestion"), {
    id: DRAFT_TOAST_ID,
    description: t("plugins.themes.draftQuestionHint", {
      seconds: DRAFT_GRACE_MS / 1000,
    }),
    duration: Number.POSITIVE_INFINITY,
    action: {
      label: t("plugins.themes.applyDraftConfirmKeep"),
      onClick: () => {
        stopWaiting?.();
        updateDraft(true);
      },
    },
  });
};
