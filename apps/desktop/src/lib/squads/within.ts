/** Null if the deadline or cancellation wins. A null deadline waits for cancellation only. */
export const within = <T>(
  work: Promise<T>,
  ms: number | null,
  stop?: AbortSignal,
): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const late = new Promise<null>((resolve) => {
    if (ms !== null) timer = setTimeout(() => resolve(null), ms);
    onAbort = () => resolve(null);
    if (stop?.aborted) onAbort();
    stop?.addEventListener("abort", onAbort);
  });
  return Promise.race([work, late]).finally(() => {
    clearTimeout(timer);
    if (onAbort) stop?.removeEventListener("abort", onAbort);
  });
};
