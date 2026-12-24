import { useEffect } from "react";
import { useWindowFocused } from "./use-window-focused";

/** Marks <html> while another app is in front, so CSS can pause motion nobody is watching. */
export const usePauseDecorativeMotion = (): void => {
  const focused = useWindowFocused();

  useEffect(() => {
    document.documentElement.toggleAttribute("data-window-inactive", !focused);
  }, [focused]);
};
