export const isWindowFocused = (): boolean =>
  document.visibilityState === "visible" && document.hasFocus();
