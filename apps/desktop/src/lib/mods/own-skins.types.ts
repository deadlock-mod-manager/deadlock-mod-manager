/**
 * `skipped`: a friend's skin is on, or a saved skin is still downloading, so
 * the hero waits. `stopped`: the profile may not change any more.
 */
export type OwnSkinsResult = "restored" | "skipped" | "failed" | "stopped";

export interface OwnSkinsProgress {
  done: number;
  total: number;
}
