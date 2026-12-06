import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowSquareOutIcon, CircleNotchIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { SQUADS_CARD_CLASS } from "./squads-card-class";
import { PROMPT_OUTLINE_BUTTON } from "./prompt-button-classes";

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
    <section className={SQUADS_CARD_CLASS} role='status'>
      <div className='flex items-center gap-2.5'>
        <CircleNotchIcon
          aria-hidden
          className='size-[18px] shrink-0 animate-spin text-primary motion-reduce:animate-none'
        />
        <p className='text-[13px] leading-[1.45]'>
          {t("squads.redesign.f.connect.waiting.body")}
        </p>
      </div>
      <div className='flex flex-wrap gap-2'>
        <Button
          className={PROMPT_OUTLINE_BUTTON}
          onClick={onCancel}
          variant='outline'>
          {t("squads.redesign.f.connect.waiting.cancel")}
        </Button>
        <Button
          className={PROMPT_OUTLINE_BUTTON}
          disabled={reopening}
          icon={<ArrowSquareOutIcon />}
          onClick={onReopen}
          variant='outline'>
          {t("squads.redesign.f.connect.waiting.reopen")}
        </Button>
      </div>
    </section>
  );
};
