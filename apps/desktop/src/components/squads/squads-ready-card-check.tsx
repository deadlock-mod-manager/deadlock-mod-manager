import { Button } from "@deadlock-mods/ui/components/button";
import {
  CheckCircleIcon,
  CircleNotchIcon,
  InfoIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import type { ReadyCheck, ReadyTone } from "./squads-ready-card-types";

const TONE_ICON = {
  ok: CheckCircleIcon,
  info: InfoIcon,
  warn: WarningCircleIcon,
  busy: CircleNotchIcon,
} satisfies Record<ReadyTone, typeof InfoIcon>;

const TONE_CLASS = {
  ok: "text-signal-good",
  info: "text-muted-foreground",
  warn: "text-signal-fair",
  busy: "animate-spin text-muted-foreground",
} satisfies Record<ReadyTone, string>;

export const SquadsReadyCardCheck = ({ check }: { check: ReadyCheck }) => {
  const Icon = TONE_ICON[check.tone];

  return (
    <li
      className={cn(
        "flex gap-2.5",
        check.action ? "items-start" : "items-center",
      )}>
      <Icon
        aria-hidden
        className={cn("size-[18px] shrink-0", TONE_CLASS[check.tone])}
      />
      <div className='flex min-w-0 flex-1 flex-col gap-px'>
        <p className='font-semibold text-[13px] leading-[17px]'>
          {check.title}
        </p>
        <p className='text-muted-foreground text-xs'>{check.detail}</p>
        {check.action && (
          <Button
            className='h-auto self-start py-1 font-semibold text-[13px] leading-[17px]'
            disabled={check.action.disabled}
            onClick={check.action.onClick}
            size='no-padding'
            variant='text'>
            {check.action.label}
          </Button>
        )}
      </div>
    </li>
  );
};
