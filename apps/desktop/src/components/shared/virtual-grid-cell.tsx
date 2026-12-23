import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useContext,
  useState,
} from "react";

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
  mounted: boolean;
  placeholderClassName: string;
  render: () => ReactNode;
}

export const VirtualGridCell = ({
  itemKey,
  mounted,
  placeholderClassName,
  render,
}: VirtualGridCellProps) => {
  const [focused, setFocused] = useState(false);
  const [pending, setPending] = useState(0);

  return (
    <div
      className='grid grid-cols-1'
      data-grid-key={itemKey}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={() => setFocused(false)}>
      {mounted || focused || pending > 0 ? (
        <PendingActions value={setPending}>{render()}</PendingActions>
      ) : (
        <div className={placeholderClassName} />
      )}
    </div>
  );
};
