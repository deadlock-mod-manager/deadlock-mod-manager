import { Button } from "@deadlock-mods/ui/components/button";
import { Label } from "@deadlock-mods/ui/components/label";
import { Switch } from "@deadlock-mods/ui/components/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { ChevronDown } from "@deadlock-mods/ui/icons";
import type { ComponentType, ReactElement, ReactNode } from "react";
import { cn } from "@/lib/utils";

interface HeaderToggleProps {
  id: string;
  icon: ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  count?: number;
  badge?: ReactNode;
  disabled?: boolean;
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
  badge,
  disabled,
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
            {badge}
          </Label>
          <Switch
            aria-description={description}
            checked={checked}
            disabled={disabled}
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

type MenuTrigger = ComponentType<{ asChild: true; children: ReactElement }>;

export const HeaderToggleMenuTrigger = ({
  label,
  trigger: Trigger,
}: {
  label: string;
  trigger: MenuTrigger;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Trigger asChild>
        <Button
          aria-label={label}
          className='size-8 text-muted-foreground aria-expanded:bg-accent aria-expanded:text-foreground aria-expanded:[&_svg]:rotate-180'
          size='icon'
          variant='ghost'>
          <ChevronDown aria-hidden />
        </Button>
      </Trigger>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);
