import type { SyncServerCheck } from "./sync-schemas";

export type SyncServerStatus =
  | "checking"
  | "connected"
  | "unreachable"
  | "notASyncServer"
  | "incompatibleProtocol";

type SyncServerCheckState = {
  data: SyncServerCheck | undefined;
  isError: boolean;
};

/** A check that failed before the server could be classified reads as unreachable. */
export const syncServerStatus = ({
  data,
  isError,
}: SyncServerCheckState): SyncServerStatus => {
  if (data) return data.status === "ok" ? "connected" : data.status;
  return isError ? "unreachable" : "checking";
};
