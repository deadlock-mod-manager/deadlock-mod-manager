import { describe, expect, it, mock } from "bun:test";
import type { ModDto } from "@deadlock-mods/shared";
import * as tauriCore from "@tauri-apps/api/core";
import type { ModDownloadItem } from "@/types/mods";

const noop = () => undefined;
const loggerMock = {
  withMetadata() {
    return this;
  },
  withError() {
    return this;
  },
  warn: noop,
  error: noop,
  info: noop,
  debug: noop,
  trace: noop,
};

mock.module("@tauri-apps/plugin-store", () => ({
  getStore: async () => ({
    get: async () => undefined,
    set: async () => {},
    delete: async () => {},
  }),
}));
mock.module("@/lib/logger", () => ({
  createLogger: () => loggerMock,
  default: loggerMock,
}));
mock.module("@tauri-apps/plugin-log", () => ({
  debug: noop,
  error: noop,
  info: noop,
  trace: noop,
  warn: noop,
}));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
const errorToasts: string[] = [];
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: {
    success: noop,
    error: (message: string) => errorToasts.push(message),
  },
}));
const REFUSED_MOD = "2";
// The backend refuses REFUSED_MOD; it accepts any other request and is still
// downloading it.
mock.module("@tauri-apps/api/core", () => ({
  ...tauriCore,
  invoke: (command: string, args?: { modId?: string }) => {
    if (command === "cancel_download") return Promise.resolve();
    return args?.modId === REFUSED_MOD
      ? Promise.reject(new Error("GameBanana file was not found"))
      : new Promise(() => {});
  },
}));
mock.module("@tauri-apps/api/event", () => ({ listen: async () => noop }));

const { queueModDownload } = await import("./use-download");
const { downloadManager } = await import("@/lib/download/manager");
const { usePersistedStore } = await import("@/lib/store");
const { ModStatus } = await import("@/types/mods");

const file: ModDownloadItem = {
  url: "https://gamebanana.com/dl/1",
  name: "mod.zip",
  size: 1,
  md5Checksum: null,
  createdAt: null,
  updatedAt: null,
};

const mod = {
  id: "mod-1",
  remoteId: "1",
  name: "Fixture",
  isMap: false,
} as ModDto;

describe("queueModDownload", () => {
  it("leaves a running download's status alone when a second request for it is rejected", () => {
    const options = { allFiles: [file], profileFolder: null };
    queueModDownload(mod, [file], options);
    const rejected: Error[] = [];
    queueModDownload(mod, [file], {
      ...options,
      onError: (error) => rejected.push(error),
    });

    expect(rejected).toHaveLength(1);
    const status = usePersistedStore
      .getState()
      .localMods.find((m) => m.remoteId === mod.remoteId)?.status;
    expect(
      status,
      "the duplicate's rejection marked the first download failed while it kept writing",
    ).toBe(ModStatus.Downloading);
  });

  it("does not report a download the user cancelled as an error", async () => {
    const cancelled = { ...mod, id: "mod-3", remoteId: "3" };
    const reported: string[] = [];
    queueModDownload(cancelled, [file], {
      allFiles: [file],
      profileFolder: null,
      onCancel: () => reported.push("cancelled"),
      onError: () => reported.push("error"),
    });
    await downloadManager.cancelDownload(cancelled.remoteId);

    expect(reported).toEqual(["cancelled"]);
    const status = usePersistedStore
      .getState()
      .localMods.find((m) => m.remoteId === cancelled.remoteId)?.status;
    expect(status).toBe(ModStatus.FailedToDownload);
  });

  it("leaves telling the user about a refused download to the caller", async () => {
    const refused = { ...mod, id: "mod-2", remoteId: REFUSED_MOD };
    const failure = await new Promise<Error>((resolve) => {
      queueModDownload(refused, [file], {
        allFiles: [file],
        profileFolder: null,
        onError: resolve,
      });
    });

    expect(failure.message).toBe("GameBanana file was not found");
    expect(
      errorToasts,
      "the download manager showed its own toast on top of the caller's",
    ).toEqual([]);
  });
});
