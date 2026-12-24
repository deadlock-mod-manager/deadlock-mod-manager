import { beforeEach, describe, expect, it, mock } from "bun:test";
import * as React from "react";

type ProgressEvent = {
  payload: {
    status:
      | "retrying"
      | "connected"
      | "waiting-for-game"
      | "waiting-for-client"
      | "monitoring-stopped"
      | "timed-out";
    address: string;
    attempt: number;
  };
};

let dispatch = (_event: ProgressEvent) => {};
const show = () => mock((_title: string, _options: { id: string }) => {});
const toast = {
  loading: show(),
  dismiss: mock((_id: string) => {}),
  warning: show(),
  success: show(),
};
mock.module("@deadlock-mods/ui/components/sonner", () => ({ toast }));
mock.module("@tauri-apps/api/event", () => ({
  listen: async (_event: string, listener: typeof dispatch) => {
    dispatch = listener;
    return () => {};
  },
}));
mock.module("react", () => ({
  ...React,
  useEffect: (effect: () => void | (() => void)) => {
    effect();
  },
}));
mock.module("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const { useServerConnectProgress } =
  await import("./use-server-connect-progress");
const { startJoinToast } = await import("@/lib/server-join-toast");
const send = (status: ProgressEvent["payload"]["status"]) =>
  dispatch({
    payload: { status, address: "203.0.113.10:27015", attempt: 1 },
  });

describe("server connect progress", () => {
  beforeEach(() => {
    for (const fn of Object.values(toast)) fn.mockClear();
    useServerConnectProgress();
  });

  it("follows one join in one toast, from the start to the connection", () => {
    startJoinToast("Alpha");
    for (const status of [
      "waiting-for-game",
      "waiting-for-client",
      "retrying",
      "connected",
    ] as const) {
      send(status);
    }
    const ids = [...toast.loading.mock.calls, ...toast.success.mock.calls].map(
      ([, options]) => options.id,
    );
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(1);
  });

  it("clears the progress when monitoring stops", () => {
    startJoinToast("Alpha");
    send("waiting-for-client");
    send("retrying");
    toast.dismiss.mockClear();
    send("monitoring-stopped");
    expect(toast.dismiss).toHaveBeenCalledWith(
      toast.loading.mock.calls[0]?.[1].id,
    );
  });

  it("keeps the manual-connect step until the player closes it", () => {
    startJoinToast("Alpha");
    send("waiting-for-client");
    send("timed-out");
    expect(toast.warning).toHaveBeenCalledWith(
      "servers.connect.failed",
      expect.objectContaining({
        id: toast.loading.mock.calls[0]?.[1].id,
        duration: Number.POSITIVE_INFINITY,
      }),
    );
  });

  it("ignores the watchdog of the join a new one replaced", () => {
    startJoinToast("Alpha");
    send("waiting-for-client");
    startJoinToast("Beta");
    toast.dismiss.mockClear();
    send("connected");
    send("timed-out");
    send("monitoring-stopped");
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.dismiss).not.toHaveBeenCalled();
  });
});
