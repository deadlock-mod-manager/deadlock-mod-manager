import type { AccountProvider } from "@deadlock-mods/shared";

const PENDING_TIMEOUT_MS = 10 * 60 * 1000;

const timers = new Map<AccountProvider, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) listener();
};

export const isAccountLinkPending = (provider: AccountProvider): boolean =>
  timers.has(provider);

export const onAccountLinkPendingChange = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const endAccountLinkPending = (provider: AccountProvider) => {
  const timer = timers.get(provider);
  if (timer === undefined) return;
  clearTimeout(timer);
  timers.delete(provider);
  notify();
};

/** The browser link flow has no reliable end signal, so waiting stops on its own after a while. */
export const markAccountLinkPending = (provider: AccountProvider) => {
  clearTimeout(timers.get(provider));
  timers.set(
    provider,
    setTimeout(() => endAccountLinkPending(provider), PENDING_TIMEOUT_MS),
  );
  notify();
};
