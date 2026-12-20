import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

interface VirtualGridProps<T> {
  items: readonly T[];
  className: string;
  scrollRef?: RefObject<HTMLElement | null>;
  placeholderClassName: string;
  renderItem: (item: T, index: number) => ReactNode;
}

export const VirtualGrid = <T,>({
  items,
  className,
  scrollRef,
  placeholderClassName,
  renderItem,
}: VirtualGridProps<T>) => {
  const gridRef = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(0);
  const [visible, setVisible] = useState(() => new Set<number>());
  const [focused, setFocused] = useState<number | null>(null);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || !scrollRef) return;
    const measure = () =>
      setColumns(getComputedStyle(grid).gridTemplateColumns.split(" ").length);
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(grid);
    return () => resize.disconnect();
  }, [scrollRef, className]);

  const rowCount = columns ? Math.ceil(items.length / columns) : 0;
  useEffect(() => {
    const grid = gridRef.current;
    const root = scrollRef?.current;
    if (!grid || !root || !rowCount) return;
    // Let the browser track rows as banners, group headers and drop targets
    // change the space above each grid in the same scroll container.
    const mounted = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting, boundingClientRect } of entries) {
          const index = Number(target.getAttribute("data-row"));
          if (isIntersecting) {
            mounted.add(index);
          } else if (mounted.delete(index) && target instanceof HTMLElement) {
            if (boundingClientRect.height > 0) {
              target.style.setProperty(
                "--row-height",
                `${boundingClientRect.height}px`,
              );
            }
          }
        }
        setVisible(new Set(mounted));
      },
      { root, rootMargin: "200px 0px" },
    );
    for (const row of grid.children) observer.observe(row);
    return () => observer.disconnect();
  }, [columns, rowCount, scrollRef]);

  return (
    <div className={className} ref={gridRef}>
      {!scrollRef
        ? items.map(renderItem)
        : Array.from({ length: rowCount }, (_, row) => {
            const start = row * columns;
            return (
              <div
                className='col-span-full grid grid-cols-subgrid'
                data-row={row}
                key={row}
                onFocusCapture={() => setFocused(row)}
                onBlurCapture={() => setFocused(null)}>
                {visible.has(row) || focused === row ? (
                  items
                    .slice(start, start + columns)
                    .map((item, index) => renderItem(item, start + index))
                ) : (
                  <div className={placeholderClassName} />
                )}
              </div>
            );
          })}
    </div>
  );
};
