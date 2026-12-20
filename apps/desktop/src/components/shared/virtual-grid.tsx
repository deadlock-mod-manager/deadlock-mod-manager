import {
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";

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
  const [focused, setFocused] = useState<string | null>(null);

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
          <div
            className='grid grid-cols-1'
            data-grid-key={key}
            key={key}
            onFocusCapture={() => setFocused(key)}
            onBlurCapture={() => setFocused(null)}>
            {visible.has(key) || focused === key || keepMounted?.(item) ? (
              renderItem(item, index)
            ) : (
              <div className={placeholderClassName} />
            )}
          </div>
        );
      })}
    </div>
  );
};
