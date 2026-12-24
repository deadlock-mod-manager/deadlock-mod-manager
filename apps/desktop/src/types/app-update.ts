/** Where an app update shows its progress. */
export type AppUpdateSurface = "dialog" | "toast";

export interface AppUpdateProgress {
  step: "downloading" | "installing";
  /** Downloaded share, 0 to 1. Missing when the server sent no size. */
  share?: number;
}
