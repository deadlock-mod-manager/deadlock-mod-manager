import { describe, expect, test } from "bun:test";
import { type SyncServerStatus, syncServerStatus } from "./server-status";
import type { SyncServerCheck } from "./sync-schemas";

describe("syncServerStatus", () => {
  test.each<[SyncServerCheck | undefined, boolean, SyncServerStatus]>([
    [undefined, false, "checking"],
    [undefined, true, "unreachable"],
    [{ status: "ok", protocol: 1 }, false, "connected"],
    [{ status: "unreachable" }, false, "unreachable"],
    [{ status: "notASyncServer" }, false, "notASyncServer"],
    [{ status: "incompatibleProtocol" }, false, "incompatibleProtocol"],
    [{ status: "ok", protocol: 1 }, true, "connected"],
  ])("%j with isError=%p is %s", (data, isError, expected) => {
    expect(syncServerStatus({ data, isError })).toBe(expected);
  });
});
