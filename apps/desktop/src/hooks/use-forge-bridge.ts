import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import { hasBuilderGrant } from "@/lib/builder-sites";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import type { BuilderSite } from "@/types/generated/BuilderSite";

export const useBuilderSites = () =>
  useQuery({
    queryKey: ["builder-sites"],
    networkMode: "always",
    queryFn: () => invoke<BuilderSite[]>("list_builder_sites"),
    staleTime: Infinity,
  });

type PermissionChange = {
  site: BuilderSite;
  enabled: boolean;
  remove?: boolean;
};

export const useBuilderAccess = () => {
  const client = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    scope: { id: "builder-access" },
    networkMode: "always",
    mutationFn: async (change: PermissionChange | null) => {
      const state = usePersistedStore.getState();
      const grants = change
        ? state.builderGrants.filter(({ id }) => id !== change.site.id)
        : state.builderGrants;
      if (change?.enabled) {
        const { id, origins } = change.site;
        grants.push({ id, origins });
      }
      await invoke("configure_forge_bridge", { grants });
      if (change) state.setBuilderGrants(grants);
      if (change?.remove) {
        await invoke("remove_builder_site", { site: change.site });
        await client.invalidateQueries({ queryKey: ["builder-sites"] });
      }
    },
    onError: (error, change) => {
      logger.withError(error).error("Failed to configure builder permissions");
      toast.error(
        t(change?.remove ? "builders.removeFailed" : "builders.unavailable"),
      );
    },
    meta: { skipGlobalErrorHandler: true },
  });
};

export const useForgeBridge = () => {
  const { mutate } = useBuilderAccess();
  useEffect(() => {
    mutate(null);
  }, [mutate]);
};

export const useConfirmBuilderAccess = () => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  return (site: BuilderSite, opening = false) =>
    confirm({
      title: t("builders.enableTitle", { site: site.name }),
      body: t("builders.enableBody", { origins: site.origins.join("\n") }),
      actionButton: t(opening ? "forge.openAction" : "forge.enableAction"),
      actionButtonVariant: "default",
      cancelButton: t(opening ? "forge.openCancel" : "forge.enableCancel"),
    });
};

export const useBuilderPrompt = () => {
  const { t } = useTranslation();
  const confirmAccess = useConfirmBuilderAccess();
  const { mutateAsync } = useBuilderAccess();
  return async (site: BuilderSite, opening: boolean) => {
    if (hasBuilderGrant(usePersistedStore.getState().builderGrants, site)) {
      if (!opening)
        toast.info(t("builders.alreadyEnabled", { site: site.name }));
      return;
    }
    if (await confirmAccess(site, opening)) {
      await mutateAsync({ site, enabled: true }).then(
        () => toast.success(t(opening ? "forge.openEnabled" : "forge.enabled")),
        () => undefined,
      );
    }
  };
};
