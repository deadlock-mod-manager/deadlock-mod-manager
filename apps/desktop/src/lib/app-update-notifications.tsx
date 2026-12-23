import { toast } from "@deadlock-mods/ui/components/sonner";
import { AppUpdateNotification } from "@/components/layout/app-update-notification";
import { AppUpdateError } from "@/lib/app-updates";
import { APP_UPDATE_TOAST_ID } from "@/lib/constants";

export const showAppUpdateError = (error: Error | null) => {
  const failure = error instanceof AppUpdateError ? error : null;
  toast.custom(
    (id) => (
      <AppUpdateNotification
        failure={failure}
        onDismiss={() => toast.dismiss(id)}
      />
    ),
    {
      id: APP_UPDATE_TOAST_ID,
      duration: Infinity,
      style: { height: "auto" },
    },
  );
};
