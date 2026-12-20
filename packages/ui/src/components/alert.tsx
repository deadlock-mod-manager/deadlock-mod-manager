import { type Icon, WarningIcon } from "@phosphor-icons/react";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "../lib/utils";
import { Button, type ButtonProps } from "./button";

const alertVariants = cva(
  "relative flex w-full flex-row items-center gap-4 rounded-lg border px-4 py-3 text-sm",
  {
    variants: {
      variant: {
        default: "bg-background text-foreground",
        destructive:
          "border-destructive/50 text-destructive dark:border-destructive [&>svg]:text-destructive",
        warning: [
          "flex-wrap gap-3 border-amber-600/30 bg-amber-500/[0.08] ps-12 text-foreground/80 [overflow-wrap:anywhere]",
          "dark:border-amber-300/25 dark:bg-amber-300/[0.07]",
        ],
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

interface AlertProps
  extends
    React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {
  icon?: React.ReactNode;
  action?: React.ReactNode;
}

const Alert = React.forwardRef<HTMLDivElement, AlertProps>(
  ({ action, children, className, icon, variant, ...props }, ref) => (
    <div
      className={cn(alertVariants({ variant }), className)}
      ref={ref}
      role='alert'
      {...props}>
      {variant === "warning" ? (
        <div className='flex min-w-0 flex-[1_1_22rem] items-center gap-3'>
          <div
            aria-hidden
            className='-ms-8 flex size-5 shrink-0 items-center justify-center text-amber-700 dark:text-amber-300 [&>svg]:size-5'>
            {icon ?? <WarningIcon weight='fill' />}
          </div>
          <div className='min-w-0 flex-1 text-pretty'>{children}</div>
        </div>
      ) : (
        <>
          {icon}
          {children}
        </>
      )}
      {action && (
        <div className='flex max-w-full flex-wrap items-center gap-2'>
          {action}
        </div>
      )}
    </div>
  ),
);
Alert.displayName = "Alert";

type AlertActionProps = Pick<
  ButtonProps,
  "children" | "isLoading" | "onClick"
> & {
  icon: Icon;
};

const AlertAction = ({
  icon: ActionIcon,
  isLoading,
  ...props
}: AlertActionProps) => (
  <Button
    {...props}
    aria-busy={isLoading}
    className={cn(
      "h-auto min-h-8 max-w-full flex-auto gap-1.5 whitespace-normal px-2.5 py-1.5 font-semibold text-[13px] leading-4",
      "border border-foreground/20 bg-secondary text-foreground",
      "hover:border-foreground/35 hover:bg-foreground/15 hover:text-foreground active:bg-foreground/20",
      "focus-visible:ring-2 focus-visible:ring-foreground/70",
    )}
    icon={<ActionIcon aria-hidden weight='bold' />}
    isLoading={isLoading}
    size='sm'
    type='button'
    variant='ghost'
  />
);

const AlertTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    className={cn("mb-0.5 font-semibold text-foreground leading-5", className)}
    ref={ref}
    {...props}
  />
));
AlertTitle.displayName = "AlertTitle";

const AlertDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <div
    className={cn("text-sm [&_p]:leading-relaxed", className)}
    ref={ref}
    {...props}
  />
));
AlertDescription.displayName = "AlertDescription";

export { Alert, AlertAction, AlertDescription, AlertTitle };
