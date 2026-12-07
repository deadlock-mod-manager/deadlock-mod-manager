import { Switch } from "@deadlock-mods/ui/components/switch";
import type { ReactNode } from "react";
import { AdvancedRow } from "./advanced-row";
import type { AdvancedRowVariant } from "./advanced-row-types";

type AdvancedSwitchRowProps = {
  id: string;
  title: string;
  badge?: ReactNode;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  indented?: boolean;
  snugDescription?: boolean;
  variant?: AdvancedRowVariant;
  divider?: boolean;
  children?: ReactNode;
};

export const AdvancedSwitchRow = ({
  id,
  title,
  badge,
  description,
  checked,
  onCheckedChange,
  disabled,
  indented,
  snugDescription,
  variant,
  divider,
  children,
}: AdvancedSwitchRowProps) => {
  const descriptionId = description ? `${id}-description` : undefined;

  return (
    <AdvancedRow
      badge={badge}
      control={
        <Switch
          aria-describedby={descriptionId}
          aria-label={title}
          checked={checked}
          className='shadow-none [&>span]:shadow-none [&>span]:data-[state=unchecked]:bg-muted-foreground'
          disabled={disabled}
          id={id}
          onCheckedChange={onCheckedChange}
        />
      }
      description={description}
      descriptionId={descriptionId}
      divider={divider}
      indented={indented}
      snugDescription={snugDescription}
      title={title}
      variant={variant}>
      {children}
    </AdvancedRow>
  );
};
