const listeners = new Map<string, Set<() => void>>();

/**
 * Runs the listener when the mod's download ends without calling its own
 * callbacks, as it does when the mod is deleted while downloading.
 */
export const onDownloadDiscarded = (modId: string, listener: () => void) => {
  const registered = listeners.get(modId) ?? new Set();
  listeners.set(modId, registered.add(listener));
  return () => {
    registered.delete(listener);
    if (registered.size === 0 && listeners.get(modId) === registered) {
      listeners.delete(modId);
    }
  };
};

export const notifyDownloadDiscarded = (modId: string) => {
  for (const listener of listeners.get(modId) ?? []) listener();
};
