import { type RefObject, useEffect } from "react";

/**
 * Radix closes a dialog when a pointer goes down outside it, which it hears on
 * the document. Stopping at the body leaves every React handler working.
 */
export const useToastClicksOverDialogs = (
  container: RefObject<HTMLElement | null>,
) => {
  useEffect(() => {
    const keepDialogOpen = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        container.current?.contains(event.target)
      ) {
        event.stopPropagation();
      }
    };
    document.body.addEventListener("pointerdown", keepDialogOpen);
    return () =>
      document.body.removeEventListener("pointerdown", keepDialogOpen);
  }, [container]);
};
