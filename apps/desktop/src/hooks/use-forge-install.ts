import { toast } from "@deadlock-mods/ui/components/sonner";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import { ModCategory } from "@/lib/constants";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { PROCESSING_TOAST_ID } from "@/lib/processing-toast-id";
import { hasBuilderGrant } from "@/lib/builder-sites";
import type { ForgeInstallRequest } from "@/types/generated/ForgeInstallRequest";
import { usePersistedStore } from "@/lib/store";
import { useModProcessor } from "./use-mod-processor";

const FORGE_INSTALL_EVENT = "forge-install-requested";
const VPK_SUFFIX = /\.vpk$/i;

// The site sends the built filename; the suffix suits the file, not the label.
const toDisplayName = (name: string, fallback: string): string =>
  name.replace(VPK_SUFFIX, "").trim() || fallback;

const finishInstall = async (path: string): Promise<void> => {
  try {
    // Unguarded on purpose: this only clears the staged payload, and a block
    // here would strand the bridge's in-flight slot.
    await invoke("finish_forge_install", { path });
  } catch (error) {
    logger.withError(error).warn("Failed to release the forge install slot");
  }
};

const toFileName = (name: string): string =>
  `${name.replace(VPK_SUFFIX, "")}.vpk`;

export const useForgeInstall = () => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const { processMod } = useModProcessor();
  const processRef = useRef(processMod);
  processRef.current = processMod;

  useEffect(() => {
    const unlisten = listen<ForgeInstallRequest>(
      FORGE_INSTALL_EVENT,
      async (event) => {
        const request = event.payload;

        const { site, origin } = request;
        const allowed = () =>
          hasBuilderGrant(usePersistedStore.getState().builderGrants, site);
        try {
          if (!allowed()) return;
          const displayName = toDisplayName(
            request.name,
            t("builders.fallbackName", { site: site.name }),
          );

          const accepted = !!(await confirm({
            title: t("builders.confirmTitle", { site: site.name }),
            body: t("builders.confirmBody", { origin, name: displayName }),
            actionButton: t("forge.confirmAction"),
            cancelButton: t("forge.confirmCancel"),
          }));

          if (!accepted) {
            logger
              .withMetadata({ feature: "forge", outcome: "declined" })
              .info("Forge install declined by user");
            return;
          }

          if (!allowed()) return;
          await processRef.current(
            {
              name: displayName,
              author: request.author ?? site.name,
              link: site.homepage,
              description: t("builders.modDescription", { site: site.name }),
            },
            ModCategory.OTHER_MISC,
            {
              kind: "staged",
              path: request.path,
              fileName: toFileName(request.name),
            },
          );
        } catch (error) {
          logger.withError(error).error("Failed to import builder mod");
          toast.error(t("builders.installFailed", { site: site.name }), {
            id: PROCESSING_TOAST_ID,
            description: getErrorMessage(error),
          });
        } finally {
          await finishInstall(request.path);
        }
      },
    );

    return () => {
      unlisten.then((dispose) => dispose()).catch(() => undefined);
    };
  }, [confirm, t]);
};
