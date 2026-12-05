import { describe, expect, it } from "bun:test";
import { create } from "zustand";
import { createSyncServerSlice, type SyncServerState } from "./sync-server";

const createTestStore = () => create<SyncServerState>()(createSyncServerSlice);

describe("sync server slice", () => {
  it("keeps the display name when the same server is saved again", () => {
    const store = createTestStore();
    store.getState().setSyncServerUrl("https://sync.example.com");
    store.getState().setSyncDisplayName("Haze main");
    store.getState().setSyncServerUrl("https://sync.example.com");
    expect(store.getState().syncDisplayName).toBe("Haze main");
  });

  it("forgets the display name when the server changes or is cleared", () => {
    const store = createTestStore();
    store.getState().setSyncServerUrl("https://sync.example.com");
    store.getState().setSyncDisplayName("Haze main");
    store.getState().setSyncServerUrl("https://other.example.com");
    expect(store.getState().syncDisplayName).toBeNull();

    store.getState().setSyncDisplayName("Haze main");
    store.getState().setSyncServerUrl(null);
    expect(store.getState()).toMatchObject({
      syncServerUrl: null,
      syncDisplayName: null,
    });
  });
});
