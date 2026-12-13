import { Label } from "@deadlock-mods/ui/components/label";
import { Switch } from "@deadlock-mods/ui/components/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface HeaderToggleProps {
  id: string;
  icon: ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  count?: number;
  /** Extra controls after the switch, such as a menu. */
  children?: ReactNode;
}

export const HeaderToggle = ({
  id,
  icon,
  title,
  description,
  checked,
  onCheckedChange,
  count,
  children,
}: HeaderToggleProps) => (
  <div className='flex items-center gap-1'>
    <Tooltip>
      <TooltipTrigger asChild>
        <div className='flex min-h-8 items-center gap-2.5'>
          <Label
            className={cn(
              "flex cursor-pointer items-center gap-1.5 text-sm [&_svg]:size-4",
              !checked && "text-muted-foreground hover:text-foreground",
            )}
            htmlFor={id}>
            {icon}
            {title}
            {count !== undefined && (
              <span className='text-primary tabular-nums'>({count})</span>
            )}
          </Label>
          <Switch
            aria-description={description}
            checked={checked}
            id={id}
            onCheckedChange={onCheckedChange}
          />
        </div>
      </TooltipTrigger>
      <TooltipContent>{description}</TooltipContent>
    </Tooltip>
    {children}
  </div>
);
