import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@deadlock-mods/ui/components/alert-dialog";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  ArrowsClockwiseIcon,
  FlaskIcon,
  ShieldWarningIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { ExperimentalBadge } from "@/components/shared/experimental-badge";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const STEPS = ["pick", "load", "keep"] as const;

const RISKS = [
  { key: "penalty", icon: ShieldWarningIcon, severe: true },
  { key: "tested", icon: FlaskIcon, severe: false },
  { key: "outdated", icon: ArrowsClockwiseIcon, severe: false },
] as const;

interface NextMatchConfirmationProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const NextMatchConfirmation = ({
  open,
  onOpenChange,
}: NextMatchConfirmationProps) => {
  const { t } = useTranslation();
  const setEnabled = usePersistedStore((state) => state.setHotSwapEnabled);

  const confirm = () => {
    setEnabled(true);
    toast.success(t("squads.advanced.hotSwapEnabledToast"), {
      description: t("squads.advanced.hotSwapEnabledToastBody"),
    });
  };

  return (
    <AlertDialog onOpenChange={onOpenChange} open={open}>
      <AlertDialogContent className='gap-5 sm:max-w-md'>
        <AlertDialogHeader>
          <div className='flex flex-wrap items-center gap-x-2 gap-y-1'>
            <AlertDialogTitle>
              {t("squads.advanced.hotSwapConfirmTitle")}
            </AlertDialogTitle>
            <ExperimentalBadge />
          </div>
          <AlertDialogDescription>
            {t("squads.advanced.hotSwapConfirmDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className='relative'>
          <div
            aria-hidden
            className='absolute top-[4px] right-[16.67%] left-[16.67%] h-px bg-border'>
            <div className='next-match-track h-full bg-primary/70' />
          </div>
          <ol className='relative grid grid-cols-3 gap-3'>
            {STEPS.map((step) => (
              <li
                className='flex flex-col items-center gap-2.5 text-center'
                key={step}>
                <span
                  aria-hidden
                  className='next-match-stop size-[9px] rounded-full bg-primary ring-4 ring-background'
                />
                <span className='text-balance text-muted-foreground text-xs leading-snug'>
                  {t(`squads.advanced.hotSwapConfirmSteps.${step}`)}
                </span>
              </li>
            ))}
          </ol>
        </div>

        <ul className='flex flex-col gap-2.5 border-border/60 border-t pt-4 text-sm'>
          {RISKS.map(({ key, icon: RiskIcon, severe }) => (
            <li className='flex gap-2.5' key={key}>
              <RiskIcon
                aria-hidden
                className={cn(
                  "mt-0.5 size-4 shrink-0",
                  severe
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-muted-foreground",
                )}
              />
              <span
                className={
                  severe ? "text-foreground" : "text-muted-foreground"
                }>
                {t(`squads.advanced.hotSwapConfirmRisks.${key}`)}
              </span>
            </li>
          ))}
        </ul>

        <AlertDialogFooter>
          <AlertDialogCancel>{t("squads.confirm.cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={confirm}>
            {t("squads.advanced.hotSwapConfirmAction")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
