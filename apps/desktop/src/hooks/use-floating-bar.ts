import { useLayoutEffect } from "react";

/**
 * Lifts toasts above the bar at the bottom of a page while it is showing. A
 * page kept in the background stays in the DOM, but its effects are undone.
 */
export const useFloatingBar = () => {
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    dataset.floatingBar = "";
    return () => {
      delete dataset.floatingBar;
    };
  }, []);
};
