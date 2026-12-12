/** `work`'s result, or null once `ms` pass or `stop` aborts first; rejects only when `work` does in time. */
export const within = <T>(
  work: Promise<T>,
  ms: number,
  stop?: AbortSignal,
): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
    onAbort = () => resolve(null);
    if (stop?.aborted) onAbort();
    stop?.addEventListener("abort", onAbort);
  });
  return Promise.race([work, late]).finally(() => {
    clearTimeout(timer);
    if (onAbort) stop?.removeEventListener("abort", onAbort);
  });
};
