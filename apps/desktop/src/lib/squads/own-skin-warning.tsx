import type { ModDto } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { ModToastCover } from "@/components/toasts/mod-toast-cover";

/** The user's own skin is off after a change nobody watched, so this stays until they close it. */
export const warnAboutOwnSkin = (
  title: string,
  id: string,
  mod: ModDto | null | undefined,
) =>
  toast.warning(title, {
    id,
    duration: Number.POSITIVE_INFINITY,
    icon: mod ? (
      <ModToastCover mod={mod} on={0} outcome='warning' />
    ) : undefined,
  });
