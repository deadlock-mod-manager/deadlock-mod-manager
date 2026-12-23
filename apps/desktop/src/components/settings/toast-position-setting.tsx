import { toast } from "@deadlock-mods/ui/components/sonner";
import { useTranslation } from "react-i18next";
import { SettingRow } from "@/components/settings/setting-row";
import { useToastPosition } from "@/hooks/use-toast-position";
import { usePersistedStore } from "@/lib/store";
import { TOAST_POSITIONS } from "@/lib/toast-positions";
import { cn } from "@/lib/utils";
import type { ToastPosition } from "@/types/toast";

const SAMPLE_TOAST_ID = "toast-position-sample";

export const ToastPositionSetting = () => {
  const { t } = useTranslation();
  const selected = useToastPosition();
  const setToastPosition = usePersistedStore((state) => state.setToastPosition);

  const choose = (position: ToastPosition) => {
    setToastPosition(position);
    toast.success(t("settings.toastPositionSample"), { id: SAMPLE_TOAST_ID });
  };

  return (
    <SettingRow
      description={t("settings.toastPositionDescription", {
        position: t(`settings.toastPositions.${selected}`),
      })}
      title={t("settings.toastPosition")}>
      <fieldset
        aria-label={t("settings.toastPosition")}
        className='grid h-32 w-[216px] grid-cols-[34px_minmax(0,1fr)] grid-rows-[12px_minmax(0,1fr)] overflow-hidden rounded-lg border bg-background'>
        <div aria-hidden className='col-span-2 border-b bg-muted/60' />
        <div aria-hidden className='border-r bg-muted/60' />
        <div className='grid grid-cols-3 grid-rows-2'>
          {TOAST_POSITIONS.map((position) => (
            <label
              className={cn(
                "group relative flex cursor-pointer px-[5px] py-[7px]",
                position.startsWith("bottom") && "items-end",
              )}
              key={position}
              title={t(`settings.toastPositions.${position}`)}>
              <input
                aria-label={t(`settings.toastPositions.${position}`)}
                checked={position === selected}
                className='peer sr-only'
                name='toast-position'
                onChange={() => choose(position)}
                type='radio'
                value={position}
              />
              <span
                aria-hidden
                className='h-[11px] w-full rounded-[3px] bg-foreground/15 outline-2 outline-offset-2 outline-primary group-hover:bg-foreground/35 peer-checked:!bg-primary peer-focus-visible:outline'
              />
            </label>
          ))}
        </div>
      </fieldset>
    </SettingRow>
  );
};
