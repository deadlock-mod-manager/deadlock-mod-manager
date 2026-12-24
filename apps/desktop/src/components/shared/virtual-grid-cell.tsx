import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ObserveCell } from "./virtual-grid";

const PendingActions = createContext<Dispatch<SetStateAction<number>> | null>(
  null,
);

/** Keep the card that owns an action mounted until the action settles. */
export const useGridAction = (action: () => Promise<void>) => {
  const setPending = useContext(PendingActions);
  return useCallback(async () => {
    setPending?.((count) => count + 1);
    try {
      await action();
    } finally {
      setPending?.((count) => count - 1);
    }
  }, [action, setPending]);
};

interface VirtualGridCellProps {
  itemKey: string;
  keepMounted: boolean;
  observe: ObserveCell;
  placeholderClassName: string;
  render: () => ReactNode;
}

export const VirtualGridCell = ({
  itemKey,
  keepMounted,
  observe,
  placeholderClassName,
  render,
}: VirtualGridCellProps) => {
  const cellRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const cell = cellRef.current;
    if (!cell) return;
    let wasNear = false;
    return observe(cell, ({ isIntersecting, boundingClientRect }) => {
      // The placeholder takes the height the card had.
      if (wasNear && !isIntersecting && boundingClientRect.height > 0) {
        cell.style.setProperty(
          "--cell-height",
          `${boundingClientRect.height}px`,
        );
      }
      wasNear = isIntersecting;
      setNear(isIntersecting);
    });
  }, [observe]);

  return (
    <div
      className='grid grid-cols-1'
      data-grid-key={itemKey}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={() => setFocused(false)}
      ref={cellRef}>
      {near || keepMounted || focused || pending > 0 ? (
        <PendingActions value={setPending}>{render()}</PendingActions>
      ) : (
        <div className={placeholderClassName} />
      )}
    </div>
  );
};
