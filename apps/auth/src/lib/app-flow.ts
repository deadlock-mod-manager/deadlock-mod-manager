const APP_FLOW_KEY = "dmm-app-flow";

/** Remembers, for this tab, that the desktop app opened the current flow, so error pages can offer a way back to it. */
export const markAppFlow = () => {
  sessionStorage.setItem(APP_FLOW_KEY, "true");
};

export const cameFromApp = () =>
  sessionStorage.getItem(APP_FLOW_KEY) === "true";
