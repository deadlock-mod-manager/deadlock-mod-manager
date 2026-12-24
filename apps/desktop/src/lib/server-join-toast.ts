import { toast } from "@deadlock-mods/ui/components/sonner";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import type { TFunction } from "i18next";
import logger from "@/lib/logger";

interface ServerJoin {
  toastId: string;
  /** Null until a join starts; the watchdog can outlive a reload of the app. */
  name: string | null;
  /** The connect watchdog reported on this join. */
  watched: boolean;
  /** The password has to be typed in the game, so that step stays on screen. */
  needsPassword: boolean;
}

const newJoin = (toastId: string, name: string | null): ServerJoin => ({
  toastId,
  name,
  watched: false,
  needsPassword: false,
});

let joins = 0;
let join = newJoin("server-join", null);

/** Replaces the toast of an earlier join, whose watchdog the new one cancels. */
export const startJoinToast = (name: string) => {
  toast.dismiss(join.toastId);
  joins += 1;
  join = newJoin(`server-join-${joins}`, name);
};

export const isJoinWatched = () => join.watched;

/** False for what an earlier join's watchdog still reports. */
export const reportsCurrentJoin = () => join.watched || join.name === null;

export const showJoinStep = (
  step: "starting" | "loading" | "retrying",
  address: string,
  t: TFunction,
) => {
  join.watched = true;
  if (join.needsPassword) return;
  toast.loading(t("servers.connect.joining", { name: join.name ?? address }), {
    id: join.toastId,
    description: t(`servers.connect.${step}`, { address }),
  });
};

export const showJoined = (address: string, t: TFunction) =>
  toast.success(
    t("servers.connect.connected", { address: join.name ?? address }),
    { id: join.toastId },
  );

/** The game got the server's address, and nothing reports what comes of it. */
export const showJoinHandedOff = (t: TFunction) =>
  toast.success(t("servers.join.launched", { name: join.name }), {
    id: join.toastId,
  });

export const showPasswordStep = (t: TFunction) => {
  join.needsPassword = true;
  toast.warning(t("servers.join.passwordSkippedTitle"), {
    id: join.toastId,
    description: t("servers.join.passwordSkipped"),
    duration: Number.POSITIVE_INFINITY,
  });
};

/** Joining by hand: the command stays on screen until the player closes it. */
export const showConnectStep = (
  { address, password }: { address: string; password?: string },
  t: TFunction,
) => {
  const current = join;
  const command = `connect ${address}`;
  const show = (copied: boolean) =>
    toast.warning(
      t("servers.connect.failed", { name: current.name ?? address }),
      {
        id: current.toastId,
        description: t(
          current.needsPassword
            ? "servers.connect.runCommandWithPassword"
            : "servers.connect.runCommand",
          { command },
        ),
        duration: Number.POSITIVE_INFINITY,
        action: {
          label: copied
            ? t("servers.connect.commandCopied")
            : t("servers.connect.copyCommand"),
          onClick: (event) => {
            event.preventDefault();
            void copy();
          },
        },
      },
    );
  const copy = async () => {
    try {
      await writeText(password ? `${command} ${password}` : command);
      if (join === current) show(true);
    } catch (error) {
      logger.withError(error).warn("Failed to copy the connect command");
      toast.error(t("servers.connect.copyFailed"));
    }
  };
  show(false);
};

export const dismissJoinToast = () => toast.dismiss(join.toastId);
