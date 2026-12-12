import { expect, it, mock } from "bun:test";
import { takeStartupDeepLink } from "./one-click-installs";
import {
  __resetForTests,
  lockWriteGate,
  markStorageReady,
} from "./store/storage";

const link = {
  download_url: "https://gamebanana.com/mmdl/12",
  mod_type: "mod",
  mod_id: "42",
};
let pending = true;
mock.module("@tauri-apps/api/core", () => ({
  invoke: async (command: string) => {
    if (command !== "take_startup_deep_link" || !pending) return null;
    pending = false;
    return link;
  },
}));

it("leaves the startup link pending until the saved profile can be loaded", async () => {
  lockWriteGate("state.json is locked");
  expect(await takeStartupDeepLink()).toBeNull();

  __resetForTests();
  markStorageReady();
  expect(await takeStartupDeepLink()).toEqual(link);
});
