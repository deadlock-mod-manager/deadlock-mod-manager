import { ProviderError } from "@deadlock-mods/common/client-errors";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  getSourceDirectory,
  suggestSourceDirectoryEntry,
} from "@/lib/api-client";
import {
  CATALOG_QUERY_DEFAULTS,
  queryGameBananaCatalog,
} from "@/lib/gamebanana-catalog";
import logger from "@/lib/logger";
import { browseNativeSource } from "@/lib/mod-sources";
import { STALE_TIME_API } from "@/lib/query-constants";
import { getMachineUid } from "@/lib/tauri-commands";

const directoryQuery = {
  queryKey: ["source-directory"],
  queryFn: getSourceDirectory,
  staleTime: STALE_TIME_API,
  meta: { skipGlobalErrorHandler: true },
};

export const useSourceDirectory = () =>
  useQuery({ ...directoryQuery, select: (directory) => directory.entries });

export const useBuilderDirectory = () =>
  useQuery({ ...directoryQuery, select: (directory) => directory.builders });

export const useSuggestToDirectory = () =>
  useMutation({
    mutationFn: async (descriptorUrl: string) => {
      const installId = await getMachineUid();
      if (!installId) {
        throw new ProviderError("No install ID to suggest the source with");
      }
      return suggestSourceDirectoryEntry({ descriptorUrl, installId });
    },
    onError: (error) =>
      logger
        .withMetadata({ feature: "source_directory" })
        .withError(error)
        .warn("Failed to suggest source to the directory"),
    meta: { skipGlobalErrorHandler: true },
  });

export const useBrowseNativeSource = (source: {
  descriptorUrl: string;
  sourceId: string;
}) =>
  useQuery({
    queryKey: ["browse-native-source", source.descriptorUrl, source.sourceId],
    queryFn: () => browseNativeSource(source),
    staleTime: STALE_TIME_API,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });

const GAMEBANANA_PREVIEW_COUNT = 3;

export const useGameBananaPreviewImages = () =>
  useQuery({
    queryKey: ["source-directory", "gamebanana-previews"],
    queryFn: async () => {
      const page = await queryGameBananaCatalog({
        ...CATALOG_QUERY_DEFAULTS,
        isAudio: false,
        hideNsfw: true,
        hideObsolete: true,
        sort: "downloadCount",
        pageSize: GAMEBANANA_PREVIEW_COUNT,
      });
      return page.items.flatMap(
        (mod) => mod.images[0] ?? mod.thumbnailUrl ?? [],
      );
    },
    staleTime: STALE_TIME_API,
    refetchOnWindowFocus: false,
  });
