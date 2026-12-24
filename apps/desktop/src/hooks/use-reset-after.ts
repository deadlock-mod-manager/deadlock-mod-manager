import { useEffect } from "react";

/** Calls `reset` once `active` has lasted `ms`, for messages that clear themselves. */
export const useResetAfter = (
  active: boolean,
  reset: () => void,
  ms: number,
) => {
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(reset, ms);
    return () => clearTimeout(timer);
  }, [active, reset, ms]);
};
