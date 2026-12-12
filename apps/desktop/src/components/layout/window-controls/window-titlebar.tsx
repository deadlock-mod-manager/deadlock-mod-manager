import { platform } from "@tauri-apps/plugin-os";
import type { HTMLProps } from "react";
import { cn } from "@/lib/utils";
import { Windows } from "./windows";

export function WindowTitlebar({
  className,
  children,
  ...props
}: Readonly<HTMLProps<HTMLDivElement>>) {
  // macOS draws its own window buttons over the top-left corner
  // (titleBarStyle "Overlay" in tauri.macos.conf.json).
  const isMac = platform() === "macos";

  return (
    <div
      className={cn(
        "flex w-full items-center justify-between bg-background",
        isMac && "pl-20",
        className,
      )}
      data-tauri-drag-region
      {...props}>
      <div className='flex min-w-0 flex-1 items-center' data-tauri-drag-region>
        {children}
      </div>
      {!isMac && <Windows />}
    </div>
  );
}
