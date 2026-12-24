import type { ModDto } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import type { TFunction } from "i18next";
import { ModToastCover } from "@/components/toasts/mod-toast-cover";
import { PROCESSING_TOAST_ID } from "@/lib/processing-toast-id";

/** Turns the processing toast into its result. A mod that is only in the library stays grey. */
export const showAddedModToast = (
  mod: ModDto,
  { enabled }: { enabled: boolean },
  t: TFunction,
) =>
  toast.success(t("addMods.addedSuccess", { name: mod.name }), {
    id: PROCESSING_TOAST_ID,
    icon: enabled ? (
      <ModToastCover from={0.85} mod={mod} on={1} outcome='success' />
    ) : (
      <ModToastCover mod={mod} on={0} outcome='success' />
    ),
  });
