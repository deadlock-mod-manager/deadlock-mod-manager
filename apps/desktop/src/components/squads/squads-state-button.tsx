import { Button, type ButtonProps } from "@deadlock-mods/ui/components/button";
import { cn } from "@/lib/utils";
import { STATE_BUTTON } from "./prompt-button-classes";

/** The state-card button of the Squads designs. */
export const SquadsStateButton = ({
  className,
  variant,
  ...props
}: ButtonProps) => (
  <Button
    className={cn(
      STATE_BUTTON,
      variant === "outline" ? "px-[13px]" : "px-3.5",
      className,
    )}
    variant={variant}
    {...props}
  />
);
