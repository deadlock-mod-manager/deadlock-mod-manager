import { Button } from "@deadlock-mods/ui/components/button";
import {
  ArrowClockwiseIcon,
  ArrowsLeftRightIcon,
  PlugsIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { squadButtonVariants } from "./squad-button-variants";
import { SquadConfirmDialog } from "./squad-confirm-dialog";
import { SquadsCard } from "./squads-card";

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
    ? "squads.states.connect.incompatible"
    : "squads.states.connect.down";

  return (
    <SquadsCard padding='regular' role='alert' stacked>
      <div className='flex items-center gap-2'>
        <span
          aria-hidden
          className='size-[7px] shrink-0 rounded-full bg-[rgb(var(--squad-danger))]'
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
          className={squadButtonVariants({
            size: "prompt",
            variant: "outline",
          })}
          disabled={checking}
          icon={<ArrowClockwiseIcon />}
          onClick={onRetry}
          variant='outline'>
          {t("squads.states.connect.down.tryAgain")}
        </Button>
        <Button
          className={squadButtonVariants({
            size: "prompt",
            variant: "outline",
          })}
          disabled={changingServer}
          onClick={() => setConfirmOpen(true)}
          variant='outline'>
          {t("squads.states.connect.changeServer")}
        </Button>
      </div>
      <SquadConfirmDialog
        actionIcon={<ArrowsLeftRightIcon />}
        actionLabel={t("squads.advanced.changeServerAction")}
        description={t("squads.advanced.changeServerDescription")}
        icon={<PlugsIcon />}
        onConfirm={onChangeServer}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
        title={t("squads.advanced.changeServerTitle")}
        tone='danger'
      />
    </SquadsCard>
  );
};
