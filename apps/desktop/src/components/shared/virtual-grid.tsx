import {
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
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

export const VirtualGrid = <T,>({
  items,
  getItemKey,
  keepMounted,
  className,
  scrollRef,
  placeholderClassName,
  renderItem,
}: VirtualGridProps<T>) => {
  const gridRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(() => new Set<string>());

  useEffect(() => {
    const grid = gridRef.current;
    const root = scrollRef?.current;
    if (!grid || !root) return;
    const mounted = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting, boundingClientRect } of entries) {
          const key = target.getAttribute("data-grid-key");
          if (key === null) continue;
          if (isIntersecting) {
            mounted.add(key);
          } else if (mounted.delete(key) && target instanceof HTMLElement) {
            if (boundingClientRect.height > 0) {
              target.style.setProperty(
                "--cell-height",
                `${boundingClientRect.height}px`,
              );
            }
          }
        }
        setVisible(new Set(mounted));
      },
      { root, rootMargin: "200px 0px" },
    );
    for (const cell of grid.children) observer.observe(cell);
    return () => observer.disconnect();
  }, [items, scrollRef]);

  return (
    <div className={className} ref={gridRef}>
      {items.map((item, index) => {
        const key = getItemKey(item);
        if (!scrollRef) {
          return <Fragment key={key}>{renderItem(item, index)}</Fragment>;
        }
        return (
          <VirtualGridCell
            itemKey={key}
            key={key}
            mounted={visible.has(key) || !!keepMounted?.(item)}
            placeholderClassName={placeholderClassName}
            render={() => renderItem(item, index)}
          />
        );
      })}
    </div>
  );
};
