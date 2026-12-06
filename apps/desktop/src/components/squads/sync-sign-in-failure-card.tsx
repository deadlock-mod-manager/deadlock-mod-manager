import { Button } from "@deadlock-mods/ui/components/button";
import {
  ArrowClockwiseIcon,
  PencilSimpleIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { SquadsCard } from "./squads-card";
import { squadButtonVariants } from "./squad-button-variants";
import type { SignInFailureReason } from "./use-sign-in-failure";

type SyncSignInFailureCardProps = {
  reason: SignInFailureReason;
  onRetry: () => void;
  onChangeAddress: () => void;
  busy: boolean;
};

export const SyncSignInFailureCard = ({
  reason,
  onRetry,
  onChangeAddress,
  busy,
}: SyncSignInFailureCardProps) => {
  const { t } = useTranslation();

  return (
    <SquadsCard padding='regular' role='alert' stacked>
      <div className='flex items-start gap-2.5'>
        <WarningCircleIcon
          aria-hidden
          className='size-[18px] shrink-0 text-[rgb(var(--squad-danger))]'
        />
        <div className='flex min-w-0 flex-col gap-[3px]'>
          <p className='font-bold text-[13px] leading-[1.21]'>
            {t(`squads.states.connect.failed.${reason}.title`)}
          </p>
          <p className='text-muted-foreground text-xs leading-[1.45]'>
            {t(`squads.states.connect.failed.${reason}.body`)}
          </p>
        </div>
      </div>
      {reason === "invalidResponse" ? (
        <Button
          className={cn(
            squadButtonVariants({ size: "prompt", variant: "outline" }),
            "self-start",
          )}
          disabled={busy}
          icon={<PencilSimpleIcon />}
          onClick={onChangeAddress}
          variant='outline'>
          {t("squads.states.connect.failed.changeAddress")}
        </Button>
      ) : (
        <Button
          className={cn(
            squadButtonVariants({ size: "prompt", variant: "outline" }),
            "self-start",
          )}
          disabled={busy}
          icon={<ArrowClockwiseIcon />}
          onClick={onRetry}
          variant='outline'>
          {t("squads.states.connect.failed.tryAgain")}
        </Button>
      )}
    </SquadsCard>
  );
};
