import { Fragment, type ReactNode, type RefObject, useMemo } from "react";
import { VirtualGridCell } from "./virtual-grid-cell";

interface VirtualGridProps<T> {
  items: readonly T[];
  getItemKey: (item: T) => string;
  keepMounted?: (item: T) => boolean;
  className: string;
  scrollRef?: RefObject<HTMLElement | null>;
  placeholderClassName: string;
  renderItem: (item: T, index: number) => ReactNode;
}

/** Reports a cell nearing or leaving the visible area. Returns its cleanup. */
export type ObserveCell = (
  cell: Element,
  onChange: (entry: IntersectionObserverEntry) => void,
) => () => void;

/** One observer for all cells, kept while the items around them change. */
const createCellObserver = (
  scrollRef: RefObject<HTMLElement | null>,
): ObserveCell => {
  const listeners = new Map<
    Element,
    (entry: IntersectionObserverEntry) => void
  >();
  let observer: IntersectionObserver | null = null;

  return (cell, onChange) => {
    // Cells mount before their grid, but after the scroll container's ref is set.
    observer ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries) listeners.get(entry.target)?.(entry);
      },
      { root: scrollRef.current, rootMargin: "200px 0px" },
    );
    listeners.set(cell, onChange);
    observer.observe(cell);
    return () => {
      observer?.unobserve(cell);
      listeners.delete(cell);
      if (listeners.size > 0) return;
      observer?.disconnect();
      observer = null;
    };
  };
};

export const VirtualGrid = <T,>({
  items,
  getItemKey,
  keepMounted,
  className,
  scrollRef,
  placeholderClassName,
  renderItem,
}: VirtualGridProps<T>) => {
  const observe = useMemo(
    () => scrollRef && createCellObserver(scrollRef),
    [scrollRef],
  );

  return (
    <div className={className}>
      {items.map((item, index) => {
        const key = getItemKey(item);
        if (!observe) {
          return <Fragment key={key}>{renderItem(item, index)}</Fragment>;
        }
        return (
          <VirtualGridCell
            keepMounted={!!keepMounted?.(item)}
            itemKey={key}
            key={key}
            observe={observe}
            placeholderClassName={placeholderClassName}
            render={() => renderItem(item, index)}
          />
        );
      })}
    </div>
  );
};
