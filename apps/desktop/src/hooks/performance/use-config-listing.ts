import type { ModDto } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useFeatureEnabled } from "@/hooks/use-feature-enabled";
import { getErrorMessage } from "@/lib/errors";
import { gameBananaImportSource } from "@/lib/performance/config-list";
import { configListing } from "@/lib/performance/config-listing";
import { defaultGameBananaFile } from "@/lib/performance/import/gamebanana-link";
import type { PerfImportNavigationState } from "@/lib/performance/import/save";
import { perfQueryKeys } from "@/lib/performance/query-keys";
import type { CatalogDownloadsDto } from "@/types/generated/CatalogDownloadsDto";
import type { ImportSource } from "@/types/generated/ImportSource";
import { usePerfCatalog } from "./use-perf-queries";

type ListedMod = Pick<ModDto, "remoteId" | "category" | "name" | "tags">;

const EMPTY_CATALOG_CONFIGS = new Map<string, boolean>();
const catalogConfigsCache = new WeakMap<object, Map<string, boolean>>();

const getCatalogConfigs = (
  catalog: ReturnType<typeof usePerfCatalog>["data"],
): Map<string, boolean> => {
  if (!catalog) return EMPTY_CATALOG_CONFIGS;
  const cached = catalogConfigsCache.get(catalog);
  if (cached) return cached;
  const next = new Map(
    catalog.community.map((config) => [
      String(config.gamebananaId),
      config.bundlesVpks,
    ]),
  );
  catalogConfigsCache.set(catalog, next);
  return next;
};

/**
 * Whether a GameBanana listing is a performance config rather than a mod.
 * With Performance turned off every listing installs as a mod.
 */
export const useConfigListing = (mod: ListedMod | undefined) => {
  const enabled = useFeatureEnabled("performance");
  const { data: catalog } = usePerfCatalog(enabled);
  const catalogConfigs = useMemo(() => getCatalogConfigs(catalog), [catalog]);
  return mod && enabled ? configListing(mod, catalogConfigs) : null;
};

/**
 * Opens the Performance page's import review for a GameBanana config: the
 * catalog's curated file when we list it, otherwise the upload's default file.
 */
export const useOpenConfigInPerformance = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: catalog } = usePerfCatalog();

  return useMutation({
    meta: { skipGlobalErrorHandler: true },
    mutationFn: async (remoteId: string): Promise<ImportSource> => {
      const listed = catalog?.community.find(
        (config) => String(config.gamebananaId) === remoteId,
      );
      if (listed) return gameBananaImportSource(listed);
      const modId = Number(remoteId);
      const files = await queryClient.fetchQuery({
        queryKey: perfQueryKeys.gameBananaFiles(modId),
        queryFn: () =>
          invoke<CatalogDownloadsDto>("get_gamebanana_submission_files", {
            remoteId,
          }),
        staleTime: 5 * 60 * 1000,
        networkMode: "always",
        meta: { skipGlobalErrorHandler: true },
      });
      const fileId = defaultGameBananaFile(files.downloads, null);
      if (fileId === null) throw new Error(t("configListing.noFiles"));
      return { kind: "gameBanana", mod_id: modId, file_id: Number(fileId) };
    },
    onSuccess: (importSource) => {
      const state: PerfImportNavigationState = {
        importSource,
        importContext: null,
      };
      navigate("/performance", { state });
    },
    onError: (error) =>
      toast.error(t("configListing.openFailed"), {
        description: getErrorMessage(error),
      }),
  });
};
