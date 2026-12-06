import { Button, type ButtonProps } from "@deadlock-mods/ui/components/button";
import { cn } from "@/lib/utils";
import { squadButtonVariants } from "./squad-button-variants";

/** The state-card button of the Squads designs. */
export const SquadsStateButton = ({
  className,
  variant,
  ...props
}: ButtonProps) => (
  <Button
    className={cn(
      squadButtonVariants({
        size: "state",
        variant: variant === "outline" ? "outline" : "primary",
      }),
      className,
    )}
    variant={variant}
    {...props}
  />
);
