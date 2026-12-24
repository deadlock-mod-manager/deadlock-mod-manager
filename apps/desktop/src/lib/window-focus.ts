export const isWindowFocused = (): boolean =>
  document.visibilityState === "visible" && document.hasFocus();

export const subscribeWindowFocus = (listener: () => void): (() => void) => {
  window.addEventListener("focus", listener);
  window.addEventListener("blur", listener);
  document.addEventListener("visibilitychange", listener);

  return () => {
    window.removeEventListener("focus", listener);
    window.removeEventListener("blur", listener);
    document.removeEventListener("visibilitychange", listener);
  };
};
