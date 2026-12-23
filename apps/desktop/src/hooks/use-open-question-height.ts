import { type RefObject, useEffect, useState } from "react";

const OPEN_TOAST = "[data-sonner-toast]:last-child:not([data-removed='true'])";

/** Height of the toast waiting for an answer inside `container`, 0 when there is none. */
export const useOpenQuestionHeight = (
  container: RefObject<HTMLElement | null>,
) => {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const element = container.current;
    if (!element) return;

    const resize = new ResizeObserver(([entry]) =>
      setHeight(entry.borderBoxSize[0].blockSize),
    );
    const followOpenToast = () => {
      resize.disconnect();
      const toast = element.querySelector(OPEN_TOAST);
      if (toast) resize.observe(toast);
      else setHeight(0);
    };
    const changes = new MutationObserver(followOpenToast);
    changes.observe(element, {
      attributeFilter: ["data-removed"],
      childList: true,
      subtree: true,
    });
    followOpenToast();

    return () => {
      changes.disconnect();
      resize.disconnect();
    };
  }, [container]);

  return height;
};
