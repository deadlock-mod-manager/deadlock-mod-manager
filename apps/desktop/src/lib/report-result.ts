import { toast } from "@deadlock-mods/ui/components/sonner";
import { notifyDesktop } from "@/lib/desktop-notifications";
import type { createModToast } from "@/lib/mods/mod-toast";

type ModToast = ReturnType<typeof createModToast>;

interface ResultOptions {
  id?: string;
  description?: string;
}

/** Shows a result in a toast, and tells the user about it in another window too. */
export const reportResult = (
  kind: "success" | "info" | "warning" | "error",
  title: string,
  { id, description }: ResultOptions = {},
) => {
  toast[kind](title, { id, description });
  notifyDesktop({ title, body: description, failed: kind === "error" });
};

/** Like {@link reportResult}, for a mod that was downloaded or installed. */
export const reportModResult = (
  modToast: ModToast,
  outcome: "succeeded" | "failed",
  title: string,
  options: Parameters<ModToast["failed"]>[1] = {},
) => {
  modToast[outcome](title, options);
  notifyDesktop({
    title,
    body: options.description,
    failed: outcome === "failed",
    afterDownloads: true,
  });
};
