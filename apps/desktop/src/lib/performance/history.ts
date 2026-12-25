import {
  isConfigHistoryEntry,
  type PerfHistoryEntry,
  type UserPerfConfig,
} from "@/lib/store/slices/performance";
import type { PerfApplyRequest } from "@/types/generated/PerfApplyRequest";
import type { PerfConfigSource } from "@/types/generated/PerfConfigSource";
import type { VideoChange } from "@/types/generated/VideoChange";
import { userConfigApplyRequest } from "./request";

/**
 * An applied request as History stores it. A user config's entries (often
 * hundreds) are left out; re-applying reads them from the config again.
 */
export type PerfHistoryRequest = Omit<PerfApplyRequest, "source"> & {
  source: Extract<PerfConfigSource, { kind: "preset" }> | { kind: "inline" };
};

export const compactHistoryRequest = (
  request: PerfApplyRequest,
): PerfHistoryRequest => ({
  configId: request.configId,
  name: request.name,
  source:
    request.source.kind === "preset" ? request.source : { kind: "inline" },
  overrides: request.overrides,
  includeEngineSections: request.includeEngineSections,
  writeVideo: request.writeVideo,
  videoVariant: request.videoVariant,
});

/** The request that re-applies a History entry, or `null` once its config was deleted. */
export const historyApplyRequest = (
  request: PerfHistoryRequest,
  userConfigs: Record<string, UserPerfConfig>,
): PerfApplyRequest | null => {
  if (request.source.kind === "preset") {
    return { ...request, source: request.source };
  }
  const config = userConfigs[request.configId];
  return config ? userConfigApplyRequest(config, request) : null;
};

/**
 * The config to bring back after it was turned off: the one applied before the
 * newest config entry in History (video.txt-only entries don't count). `null`
 * when that entry isn't a removal or the config was deleted since.
 */
export const turnedOffRequest = (
  history: PerfHistoryEntry[],
  userConfigs: Record<string, UserPerfConfig>,
): PerfApplyRequest | null => {
  const [latest, previous] = history.filter(isConfigHistoryEntry);
  if (latest?.action !== "removed") return null;
  return previous?.action === "applied" && previous.request
    ? historyApplyRequest(previous.request, userConfigs)
    : null;
};

/**
 * Video.txt changes made outside the app that History doesn't show yet: ones
 * not logged since the last apply, removal or restore, or since the player
 * kept or reverted that setting. A setting changed back and forth logs again.
 */
export const unloggedVideoChanges = (
  history: PerfHistoryEntry[],
  changes: VideoChange[],
): VideoChange[] => {
  const logged = new Set<string>();
  const settled = new Set<string>();
  for (const entry of history) {
    if (entry.action === "videoKept" || entry.action === "videoReverted") {
      for (const key of entry.keys) settled.add(key.toLowerCase());
      continue;
    }
    if (entry.action !== "videoChanged") break;
    for (const change of entry.changes) {
      if (!settled.has(change.key.toLowerCase())) logged.add(changeKey(change));
    }
  }
  return changes.filter((change) => !logged.has(changeKey(change)));
};

const changeKey = ({ key, current }: Pick<VideoChange, "key" | "current">) =>
  `${key.toLowerCase()}=${current ?? ""}`;
