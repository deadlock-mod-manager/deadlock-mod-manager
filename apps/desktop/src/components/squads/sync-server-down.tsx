import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChangeServerDialog } from "./change-server-dialog";
import { SQUADS_CARD_CLASS } from "./squads-card-class";
import { PROMPT_OUTLINE_BUTTON } from "./prompt-button-classes";

type SyncServerDownProps = {
  host: string;
  /** A server that answers but speaks another protocol version. */
  incompatible: boolean;
  checking: boolean;
  changingServer: boolean;
  onRetry: () => void;
  onChangeServer: () => void;
};

export const SyncServerDown = ({
  host,
  incompatible,
  checking,
  changingServer,
  onRetry,
  onChangeServer,
}: SyncServerDownProps) => {
  const { t } = useTranslation();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const copy = incompatible
    ? "squads.redesign.f.connect.incompatible"
    : "squads.redesign.f.connect.down";

  return (
    <section className={SQUADS_CARD_CLASS} role='alert'>
      <div className='flex items-center gap-2'>
        <span
          aria-hidden
          className='size-[7px] shrink-0 rounded-full bg-[#F87171]'
        />
        <p className='font-semibold text-[13px] leading-[1.21]'>
          {t(`${copy}.title`, { host })}
        </p>
      </div>
      <p className='text-muted-foreground text-xs leading-[1.45]'>
        {t(`${copy}.body`)}
      </p>
      <div className='flex flex-wrap gap-2'>
        <Button
          className={PROMPT_OUTLINE_BUTTON}
          disabled={checking}
          icon={<ArrowClockwiseIcon />}
          onClick={onRetry}
          variant='outline'>
          {t("squads.redesign.f.connect.down.tryAgain")}
        </Button>
        <Button
          className={PROMPT_OUTLINE_BUTTON}
          disabled={changingServer}
          onClick={() => setConfirmOpen(true)}
          variant='outline'>
          {t("squads.redesign.f.connect.changeServer")}
        </Button>
      </div>
      <ChangeServerDialog
        onConfirm={onChangeServer}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
      />
    </section>
  );
};
