import {
  CircleNotchIcon,
  InfoIcon,
  WarningCircleIcon,
  WarningIcon,
  XIcon,
} from "@phosphor-icons/react";
import type { ComponentProps, CSSProperties } from "react";
import { Toaster as Sonner } from "sonner";
import { cn } from "../lib/utils";

const TickIcon = () => (
  <svg aria-hidden className='dmm-toast-tick' viewBox='0 0 256 256'>
    <circle cx='128' cy='128' r='96' />
    <path d='M88 136l24 24 56-56' pathLength={1} />
  </svg>
);

const icons = {
  success: <TickIcon />,
  info: <InfoIcon />,
  warning: <WarningIcon />,
  error: <WarningCircleIcon />,
  loading: <CircleNotchIcon className='dmm-toast-spinner' />,
  close: <XIcon />,
};

const width: CSSProperties & { "--width": string } = { "--width": "380px" };

type ToasterProps = Omit<
  ComponentProps<typeof Sonner>,
  "icons" | "style" | "theme"
>;

/** Needs `styles/sonner.css`, which takes its colors from the active theme. */
export const Toaster = ({
  className,
  toastOptions,
  ...props
}: ToasterProps) => (
  <Sonner
    className={cn("dmm-toaster", className)}
    closeButton
    gap={8}
    icons={icons}
    style={width}
    toastOptions={{
      ...toastOptions,
      className: "dmm-toast",
      unstyled: true,
    }}
    {...props}
  />
);

export { toast } from "../lib/toast";
