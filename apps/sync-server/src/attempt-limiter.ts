interface AttemptWindow {
  attempts: number;
  resetAt: number;
}

const DEFAULT_MAX_TRACKED_KEYS = 50_000;

/**
 * Counts attempts per key in fixed windows; a key is blocked when `cost` more attempts would pass `maxAttempts`.
 * At `maxTrackedKeys` live keys the oldest window is dropped, so memory stays bounded under a flood of fresh keys.
 */
export const createAttemptLimiter = (
  maxAttempts: number,
  windowMs: number,
  maxTrackedKeys = DEFAULT_MAX_TRACKED_KEYS,
) => {
  // Insertion order is window start order, and every window lasts `windowMs`, so the first entry expires first.
  const windows = new Map<string, AttemptWindow>();

  const dropExpiredAndOverflow = (now: number) => {
    for (const [key, window] of windows) {
      if (window.resetAt > now && windows.size <= maxTrackedKeys) return;
      windows.delete(key);
    }
  };

  return {
    isBlocked: (keys: readonly string[], now: number, cost = 1): boolean =>
      keys.some((key) => {
        const window = windows.get(key);
        return (
          window !== undefined &&
          window.resetAt > now &&
          window.attempts + cost > maxAttempts
        );
      }),
    record: (keys: readonly string[], now: number, attempts = 1): void => {
      for (const key of keys) {
        const window = windows.get(key);
        if (window && window.resetAt > now) {
          window.attempts += attempts;
        } else {
          windows.delete(key);
          windows.set(key, { attempts, resetAt: now + windowMs });
        }
      }
      dropExpiredAndOverflow(now);
    },
  };
};
