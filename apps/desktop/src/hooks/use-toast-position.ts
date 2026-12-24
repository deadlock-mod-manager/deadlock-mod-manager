import { usePersistedStore } from "@/lib/store";
import { DEFAULT_TOAST_POSITION, TOAST_POSITIONS } from "@/lib/toast-positions";

/** A newer version may have saved a position this one doesn't know. */
export const useToastPosition = () => {
  const saved = usePersistedStore((state) => state.toastPosition);
  return (
    TOAST_POSITIONS.find((position) => position === saved) ??
    DEFAULT_TOAST_POSITION
  );
};
