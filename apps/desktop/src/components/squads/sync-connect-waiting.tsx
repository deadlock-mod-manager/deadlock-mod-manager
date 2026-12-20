import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowSquareOutIcon, CircleNotchIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { SquadsCard } from "./squads-card";
import { squadButtonVariants } from "./squad-button-variants";

type SyncConnectWaitingProps = {
  onCancel: () => void;
  onReopen: () => void;
  reopening: boolean;
};

export const SyncConnectWaiting = ({
  onCancel,
  onReopen,
  reopening,
}: SyncConnectWaitingProps) => {
  const { t } = useTranslation();

  return (
    <SquadsCard padding='regular' role='status' stacked>
      <div className='flex items-center gap-2.5'>
        <CircleNotchIcon
          aria-hidden
          className='size-[18px] shrink-0 animate-spin text-primary motion-reduce:animate-none'
        />
        <p className='text-[13px] leading-[1.45]'>
          {t("squads.states.connect.waiting.body")}
        </p>
      </div>
      <div className='flex flex-wrap gap-2'>
        <Button
          className={squadButtonVariants({
            size: "prompt",
            variant: "outline",
          })}
          onClick={onCancel}
          variant='outline'>
          {t("squads.states.connect.waiting.cancel")}
        </Button>
        <Button
          className={squadButtonVariants({
            size: "prompt",
            variant: "outline",
          })}
          disabled={reopening}
          icon={<ArrowSquareOutIcon />}
          onClick={onReopen}
          variant='outline'>
          {t("squads.states.connect.waiting.reopen")}
        </Button>
      </div>
    </SquadsCard>
  );
};
