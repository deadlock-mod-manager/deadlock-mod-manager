import type { Window } from "@tauri-apps/api/window";
import { platform } from "@tauri-apps/plugin-os";
import { useContext } from "react";
import { cn } from "@/lib/utils";
import TauriAppWindowContext from "./window-context";

type ResizeDirection = Parameters<Window["startResizeDragging"]>[0];

const HANDLES = [
  ["North", "inset-x-2 top-0 h-1 cursor-n-resize"],
  ["South", "inset-x-2 bottom-0 h-1 cursor-s-resize"],
  ["West", "inset-y-2 left-0 w-1 cursor-w-resize"],
  ["East", "inset-y-2 right-0 w-1 cursor-e-resize"],
  ["NorthWest", "top-0 left-0 size-2 cursor-nw-resize"],
  ["NorthEast", "top-0 right-0 size-2 cursor-ne-resize"],
  ["SouthWest", "bottom-0 left-0 size-2 cursor-sw-resize"],
  ["SouthEast", "right-0 bottom-0 size-2 cursor-se-resize"],
] satisfies ReadonlyArray<readonly [ResizeDirection, string]>;

// CEF frameless windows have no native resize border.
export function WindowResizeHandles() {
  const { appWindow, isWindowMaximized, isWindowFullscreen } = useContext(
    TauriAppWindowContext,
  );

  if (
    !appWindow ||
    isWindowMaximized ||
    isWindowFullscreen ||
    platform() === "macos"
  )
    return null;

  return HANDLES.map(([direction, className]) => (
    <div
      aria-hidden
      className={cn("fixed z-[200]", className)}
      key={direction}
      onMouseDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        void appWindow.startResizeDragging(direction);
      }}
    />
  ));
}
