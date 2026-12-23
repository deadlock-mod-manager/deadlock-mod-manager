import { afterEach, describe, expect, it } from "bun:test";
import { type ToastT, toast as sonner } from "sonner";
import { toast } from "./toast";
import { QUESTION_TOASTER_ID } from "./toast-constants";

const active = (): ToastT[] =>
  sonner.getToasts().filter((entry) => !("dismiss" in entry));

const retry = { label: "Retry", onClick: () => {} };

afterEach(() => {
  sonner.dismiss();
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
