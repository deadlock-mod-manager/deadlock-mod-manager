import { Button } from "@deadlock-mods/ui/components/button";
import {
  ArrowClockwiseIcon,
  PencilSimpleIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { SQUADS_CARD_CLASS } from "./squads-card-class";
import { PROMPT_OUTLINE_BUTTON } from "./prompt-button-classes";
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
    <section className={SQUADS_CARD_CLASS} role='alert'>
      <div className='flex items-start gap-2.5'>
        <WarningCircleIcon
          aria-hidden
          className='size-[18px] shrink-0 text-[#F87171]'
        />
        <div className='flex min-w-0 flex-col gap-[3px]'>
          <p className='font-bold text-[13px] leading-[1.21]'>
            {t(`squads.redesign.f.connect.failed.${reason}.title`)}
          </p>
          <p className='text-muted-foreground text-xs leading-[1.45]'>
            {t(`squads.redesign.f.connect.failed.${reason}.body`)}
          </p>
        </div>
      </div>
      {reason === "invalidResponse" ? (
        <Button
          className={cn(PROMPT_OUTLINE_BUTTON, "self-start")}
          disabled={busy}
          icon={<PencilSimpleIcon />}
          onClick={onChangeAddress}
          variant='outline'>
          {t("squads.redesign.f.connect.failed.changeAddress")}
        </Button>
      ) : (
        <Button
          className={cn(PROMPT_OUTLINE_BUTTON, "self-start")}
          disabled={busy}
          icon={<ArrowClockwiseIcon />}
          onClick={onRetry}
          variant='outline'>
          {t("squads.redesign.f.connect.failed.tryAgain")}
        </Button>
      )}
    </section>
  );
};
