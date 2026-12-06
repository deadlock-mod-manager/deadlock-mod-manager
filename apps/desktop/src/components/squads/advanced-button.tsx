import { Button, type ButtonProps } from "@deadlock-mods/ui/components/button";
import type { Icon } from "@phosphor-icons/react";
import { ADVANCED_BUTTON } from "./prompt-button-classes";

type AdvancedButtonProps = Omit<
  ButtonProps,
  "variant" | "size" | "className" | "icon"
> & {
  icon: Icon;
};

export const AdvancedButton = ({
  icon: ButtonIcon,
  children,
  ...props
}: AdvancedButtonProps) => (
  <Button className={ADVANCED_BUTTON} variant='outline' {...props}>
    <ButtonIcon className='h-4 w-4' />
    {children}
  </Button>
);
