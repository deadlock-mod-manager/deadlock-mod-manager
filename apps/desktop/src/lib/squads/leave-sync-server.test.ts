import { describe, expect, it } from "bun:test";
import { leaveSyncServer } from "./leave-sync-server";

const ORIGIN = "https://a.example.com";

describe("leaveSyncServer", () => {
  it("clears the loadout, the status and the mains before signing out", async () => {
    const events: string[] = [];
    await leaveSyncServer(ORIGIN, {
      clearLoadout: async (origin) => {
        events.push(`clear:start:${origin}`);
        await Promise.resolve();
        events.push("clear:end");
      },
      clearStatus: async (origin) => {
        events.push(`status:${origin}`);
      },
      clearMains: async (origin) => {
        events.push(`mains:${origin}`);
      },
      signOut: async (origin) => {
        events.push(`signOut:${origin}`);
      },
    });
    expect(events).toEqual([
      `clear:start:${ORIGIN}`,
      `status:${ORIGIN}`,
      `mains:${ORIGIN}`,
      "clear:end",
      `signOut:${ORIGIN}`,
    ]);
  });

  it("still signs out when the clear fails", async () => {
    const signedOut: string[] = [];
    await leaveSyncServer(ORIGIN, {
      clearLoadout: () => Promise.reject(new Error("offline")),
      clearStatus: async () => {},
      clearMains: async () => {},
      signOut: async (origin) => {
        signedOut.push(origin);
      },
    });
    expect(signedOut).toEqual([ORIGIN]);
  });

  it("still signs out when the clear never answers", async () => {
    const signedOut: string[] = [];
    await leaveSyncServer(ORIGIN, {
      clearLoadout: () => new Promise<void>(() => {}),
      clearStatus: async () => {},
      clearMains: async () => {},
      signOut: async (origin) => {
        signedOut.push(origin);
      },
      clearTimeoutMs: 5,
    });
    expect(signedOut).toEqual([ORIGIN]);
  });
});
