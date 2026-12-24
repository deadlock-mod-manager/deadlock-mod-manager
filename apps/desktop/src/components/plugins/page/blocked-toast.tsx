import { toast } from "@deadlock-mods/ui/components/sonner";
import { ShieldWarningIcon } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import type { TFunction } from "i18next";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { usePluginProfiles } from "@/components/plugins/access/use-plugin-profiles";
import { findPermission } from "@/components/plugins/plugin-permissions";
import {
  EXTERNAL_PLUGINS_BLOCKED_EVENT,
  externalPluginBlockedQueryKey,
} from "@/lib/external-plugins";
import type { ExternalPluginActivity } from "@/types/generated/ExternalPluginActivity";
import type { ExternalPluginBlockedEvent } from "@/types/generated/ExternalPluginBlockedEvent";
import type { ExternalPluginSummary } from "@/types/generated/ExternalPluginSummary";

/** The newest request DMM refused for this plugin, until dismissed. Stored in
 * the query cache so it survives remounts and can be seeded directly. */
export const useBlockedRequest = (pluginId: string) => {
  const queryClient = useQueryClient();
  const queryKey = externalPluginBlockedQueryKey(pluginId);

  useEffect(() => {
    const unlisten = listen<ExternalPluginBlockedEvent>(
      EXTERNAL_PLUGINS_BLOCKED_EVENT,
      ({ payload }) => {
        queryClient.setQueryData<ExternalPluginActivity | null>(
          externalPluginBlockedQueryKey(payload.pluginId),
          payload.activity,
        );
      },
    );
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [queryClient]);

  const blocked = useQuery<ExternalPluginActivity | null>({
    queryKey,
    queryFn: () => null,
    initialData: null,
    staleTime: Number.POSITIVE_INFINITY,
  });

  return {
    activity: blocked.data,
    dismiss: () =>
      queryClient.setQueryData<ExternalPluginActivity | null>(queryKey, null),
  };
};

const describeBlocked = (
  t: TFunction,
  plugin: ExternalPluginSummary,
  activity: ExternalPluginActivity,
  profileName: (folder: string) => string,
) => {
  const name = plugin.name;
  const grant = plugin.grant;
  if (activity.reason === "unknown_method") {
    return t("plugins.page.blocked.unknown", {
      name,
      method: activity.method ?? "",
    });
  }
  switch (activity.permission) {
    case "files":
      return grant?.file
        ? t("plugins.page.blocked.filesOnly", { name, file: grant.file.name })
        : t("plugins.page.blocked.files", { name });
    case "mods": {
      const grantedFolder = grant?.profileFolder ?? null;
      const only = grantedFolder === null ? null : profileName(grantedFolder);
      if (activity.profileFolder) {
        const target = profileName(activity.profileFolder);
        return only
          ? t("plugins.page.blocked.modsInOnly", {
              name,
              target,
              profile: only,
            })
          : t("plugins.page.blocked.modsIn", { name, target });
      }
      return only
        ? t("plugins.page.blocked.modsOnly", { name, profile: only })
        : t("plugins.page.blocked.mods", { name });
    }
    case "network": {
      const hosts = findPermission(
        plugin.requiredPermissions,
        "network",
      )?.hosts;
      if (!activity.host) return t("plugins.page.blocked.networkAny", { name });
      return hosts
        ? t("plugins.page.blocked.networkOnly", {
            name,
            host: activity.host,
            hosts: hosts.join(", "),
          })
        : t("plugins.page.blocked.network", { name, host: activity.host });
    }
    case "gameFiles":
      return t("plugins.page.blocked.gameFiles", { name });
    case "game":
      return t("plugins.page.blocked.game", { name });
    case "events":
      return t("plugins.page.blocked.events", { name });
    case "storage":
      return t("plugins.page.blocked.storage", { name });
    case "notifications":
      return t("plugins.page.blocked.notifications", { name });
    case null:
      return t("plugins.page.blocked.generic", { name });
  }
};

type BlockedToastProps = {
  plugin: ExternalPluginSummary;
  activity: ExternalPluginActivity;
  onDismiss: () => void;
  onReviewAccess: () => void;
};

/** Shown only while the plugin's page is open. The request comes back with the page until it is answered. */
export const BlockedToast = ({
  plugin,
  activity,
  onDismiss,
  onReviewAccess,
}: BlockedToastProps) => {
  const { t } = useTranslation();
  const { findProfileName } = usePluginProfiles();
  const profileName = (folder: string) => findProfileName(folder) ?? folder;
  const id = `plugin-blocked:${plugin.id}`;
  const title = t("plugins.page.blocked.title");
  const description = describeBlocked(t, plugin, activity, profileName);
  const reviewLabel = t("plugins.page.blocked.review");
  const handlers = useRef({ onDismiss, onReviewAccess });
  handlers.current = { onDismiss, onReviewAccess };

  useEffect(() => {
    // Leaving the page closes the toast too, which is not the user's answer.
    let onPage = true;
    toast.warning(title, {
      id,
      description,
      duration: Number.POSITIVE_INFINITY,
      icon: <ShieldWarningIcon />,
      action: {
        label: reviewLabel,
        onClick: () => handlers.current.onReviewAccess(),
      },
      onDismiss: () => {
        if (onPage) handlers.current.onDismiss();
      },
    });
    return () => {
      onPage = false;
      toast.dismiss(id);
    };
  }, [id, title, description, reviewLabel]);

  return null;
};
