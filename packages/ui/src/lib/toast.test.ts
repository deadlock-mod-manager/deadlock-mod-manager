import { afterEach, describe, expect, it } from "bun:test";
import { type ToastT, toast as sonner } from "sonner";
import { toast } from "./toast";
import { QUESTION_TOASTER_ID } from "./toast-constants";

const active = (): ToastT[] =>
  sonner.getToasts().filter((entry) => !("dismiss" in entry));

const retry = { label: "Retry", onClick: () => {} };

const isClickable = <T>(button: T): button is T & { onClick: () => void } =>
  typeof button === "object" && button !== null && "onClick" in button;

const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 0;
globalThis.requestAnimationFrame = (callback) => {
  frames.set(++nextFrame, callback);
  return nextFrame;
};
globalThis.cancelAnimationFrame = (frame) => {
  frames.delete(frame);
};
const runFrame = () => {
  const due = [...frames.values()];
  frames.clear();
  for (const callback of due) callback(0);
};

afterEach(() => {
  sonner.dismiss();
  runFrame();
});

describe("toast", () => {
  it("drops the old text, button and toaster when a question settles", () => {
    toast.error("Install failed", {
      action: retry,
      description: "The file is in use",
      duration: Number.POSITIVE_INFINITY,
      id: "install",
    });
    expect(active()).toMatchObject([{ toasterId: QUESTION_TOASTER_ID }]);

    toast.success("Installed", { id: "install" });

    const [settled, ...others] = active();
    expect(others).toEqual([]);
    expect(settled).toMatchObject({ title: "Installed", type: "success" });
    expect(settled.action).toBeUndefined();
    expect(settled.description).toBeUndefined();
    expect(settled.toasterId).toBeUndefined();
    expect(settled.duration).toBeLessThan(Number.POSITIVE_INFINITY);
  });

  it("shows an id again after another toaster dropped it", () => {
    const closed = { delete: true, id: "update" };
    sonner("You have the latest version", closed);

    toast.info("Update available", {
      duration: Number.POSITIVE_INFINITY,
      id: "update",
    });

    expect(active()).toMatchObject([
      { delete: undefined, toasterId: QUESTION_TOASTER_ID },
    ]);
  });

  it("keeps the result apart from progress that was just hidden", () => {
    let hidden = false;
    toast.loading("Downloading", {
      cancel: { label: "Hide", onClick: () => (hidden = true) },
      id: "download",
    });
    const [progress] = active();
    if (!isClickable(progress.cancel)) {
      throw new Error("The progress toast has no Hide button");
    }
    progress.cancel.onClick();
    toast.success("Downloaded", { id: "download" });

    expect(hidden).toBe(true);
    const result = active().find(({ title }) => title === "Downloaded");
    expect(result?.id).toBeDefined();
    expect(result?.id).not.toBe(progress.id);

    toast.success("Downloaded again", { id: "download" });
    expect(active().at(-1)?.id).toBe(result?.id);
  });

  it("gives a dismissed id a new toast once the old one is closing", () => {
    toast.loading("Restoring", { id: "restore" });
    toast.dismiss("restore");
    toast.success("Restored", { id: "restore" });
    expect(active()).toMatchObject([{ id: "restore", title: "Restored" }]);

    toast.dismiss("restore");
    runFrame();
    toast.loading("Restoring", { id: "restore" });
    expect(active().at(-1)?.id).not.toBe("restore");
  });

  it("shows a repeated error once and keeps different errors apart", () => {
    toast.error("Failed", { description: "Offline" });
    toast.error("Failed", { description: "Offline" });
    toast.error("Failed", { description: "Disk full" });

    expect(active().map((entry) => entry.description)).toEqual([
      "Offline",
      "Disk full",
    ]);
  });
});
