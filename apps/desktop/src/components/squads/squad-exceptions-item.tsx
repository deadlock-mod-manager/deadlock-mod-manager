import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { ROW_OUTLINE_BUTTON } from "./prompt-button-classes";

type SquadExceptionsItemProps = {
  visual: ReactNode;
  name: string;
  detail: string;
  actionLabel: string;
  onAction: () => void;
};

export const SquadExceptionsItem = ({
  visual,
  name,
  detail,
  actionLabel,
  onAction,
}: SquadExceptionsItemProps) => (
  <li className='flex items-center gap-2.5 py-2'>
    {visual}
    <div className='flex min-w-0 flex-1 flex-col gap-px'>
      <span className='truncate font-semibold text-[13px] leading-[17px]'>
        {name}
      </span>
      <span className='truncate text-muted-foreground text-xs leading-4'>
        {detail}
      </span>
    </div>
    <Button
      className={`${ROW_OUTLINE_BUTTON} shrink-0 gap-2`}
      onClick={onAction}
      variant='outline'>
      <ArrowCounterClockwiseIcon className='h-4 w-4' />
      {actionLabel}
    </Button>
  </li>
);
