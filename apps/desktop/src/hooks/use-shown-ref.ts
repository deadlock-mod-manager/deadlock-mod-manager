import { useEffect, useRef } from "react";

/**
 * True while the caller is mounted and `shown`. A result that arrives later
 * needs a toast, because an inline message would not be on screen.
 */
export const useShownRef = (shown = true) => {
  const ref = useRef(false);
  useEffect(() => {
    ref.current = shown;
    return () => {
      ref.current = false;
    };
  }, [shown]);
  return ref;
};
