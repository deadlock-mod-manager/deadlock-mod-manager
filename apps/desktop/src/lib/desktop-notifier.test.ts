import { beforeEach, describe, expect, it } from "bun:test";
import { type DesktopNotification, DesktopNotifier } from "./desktop-notifier";

let enabled: boolean;
let focused: boolean;
let gameRunning: boolean;
let downloading: boolean;
let sent: DesktopNotification[];
let notifier: DesktopNotifier;
let check: () => Promise<void>;
let returnToApp: () => void;

beforeEach(() => {
  enabled = true;
  focused = false;
  gameRunning = false;
  downloading = false;
  sent = [];
  let wake: (() => void) | undefined;
  check = async () => {
    wake?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  notifier = new DesktopNotifier({
    isEnabled: () => enabled,
    isWindowFocused: () => focused,
    isGameRunning: async () => gameRunning,
    hasRunningDownloads: () => downloading,
    summarize: (merged) => ({
      title: merged.map(({ title }) => title).join("+"),
    }),
    send: async (notification) => {
      sent.push(notification);
    },
    onWindowFocus: (listener) => {
      returnToApp = listener;
      return () => {};
    },
    wait: () =>
      new Promise((resolve) => {
        wake = resolve;
      }),
  });
});

const titles = () => sent.map(({ title }) => title);

describe("DesktopNotifier", () => {
  it("sends nothing while it is off or the app is the active window", async () => {
    enabled = false;
    notifier.notify({ title: "off" });
    enabled = true;
    focused = true;
    notifier.notify({ title: "active" });
    focused = false;
    await check();

    expect(titles()).toEqual([]);
  });

  it("waits until Deadlock closes, then sends one summary", async () => {
    gameRunning = true;
    notifier.notify({ title: "a" });
    notifier.notify({ title: "b" });
    await check();
    expect(titles()).toEqual([]);

    gameRunning = false;
    await check();
    expect(titles()).toEqual(["a+b"]);
  });

  it("drops what is waiting when the user comes back", async () => {
    gameRunning = true;
    notifier.notify({ title: "a" });
    await check();
    returnToApp();
    gameRunning = false;
    notifier.notify({ title: "b" });
    await check();

    expect(titles()).toEqual(["b"]);
  });

  it("holds downloads until the last one ends without holding the rest", async () => {
    downloading = true;
    notifier.notify({ title: "mod 1", afterDownloads: true });
    notifier.notify({ title: "backup" });
    await check();
    expect(titles()).toEqual(["backup"]);

    notifier.notify({ title: "mod 2", afterDownloads: true });
    downloading = false;
    await check();
    expect(titles()).toEqual(["backup", "mod 1+mod 2"]);
  });

  it("keeps a keyed notification out of the summary, and only the latest", async () => {
    notifier.notify({ title: "old crash", key: "crash" });
    notifier.notify({ title: "a" });
    notifier.notify({ title: "b" });
    notifier.notify({ title: "new crash", key: "crash" });
    notifier.notify({ title: "gone", key: "other" });
    notifier.withdraw("other");
    await check();

    expect(titles().sort()).toEqual(["a+b", "new crash"]);
  });
});
