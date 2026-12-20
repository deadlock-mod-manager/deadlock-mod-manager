import { CommandItem } from "@deadlock-mods/ui/components/command";
import type { ReactNode } from "react";

type FriendTargetItemProps = {
  value: string;
  icon: ReactNode;
  name: string;
  detail?: string;
  trailing: ReactNode;
  disabled?: boolean;
  onSelect: () => void;
};

/** One person Enter would send a request to, with what the field resolved to. */
export const FriendTargetItem = ({
  value,
  icon,
  name,
  detail,
  trailing,
  disabled,
  onSelect,
}: FriendTargetItemProps) => (
  <CommandItem
    className='gap-2.5 rounded-[8px] p-2 data-[disabled=true]:opacity-100'
    disabled={disabled}
    onSelect={onSelect}
    value={value}>
    {icon}
    <div className='min-w-0 flex-1'>
      <p className='truncate text-sm'>{name}</p>
      {detail && (
        <p className='truncate text-muted-foreground text-xs'>{detail}</p>
      )}
    </div>
    <span className='shrink-0 text-muted-foreground text-xs'>{trailing}</span>
  </CommandItem>
);
