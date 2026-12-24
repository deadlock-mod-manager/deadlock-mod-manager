import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  showAppUpdateAvailable,
  showAppUpdateError,
} from "@/lib/app-update-notifications";
import { type AppUpdate, checkForAppUpdates } from "@/lib/app-updates";
import { APP_UPDATE_TOAST_ID } from "@/lib/constants";
import { GC_TIME_UPDATER, STALE_TIME_UPDATER } from "@/lib/query-constants";
import { isFlatpak } from "@/lib/tauri-commands";
import { useResetAfter } from "./use-reset-after";
import useUpdateManager from "./use-update-manager";

const NATIVE_UPDATES_QUERY_KEY = ["app-updates", "native"] as const;
const IS_FLATPAK_QUERY_KEY = ["app-env", "is-flatpak"] as const;

const LATEST_VERSION_MS = 4000;

/** With `showsLatestVersion`, the caller shows `isLatestVersion` instead of a toast. */
export const useCheckForUpdates = ({ showsLatestVersion = false } = {}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { startUpdate, isInstalling, isInstallRunning } =
    useUpdateManager("toast");

  const { data: isRunningAsFlatpak = false } = useQuery({
    queryKey: IS_FLATPAK_QUERY_KEY,
    queryFn: isFlatpak,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const {
    data: nativeUpdate,
    isLoading: isNativeLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: NATIVE_UPDATES_QUERY_KEY,
    queryFn: () => checkForAppUpdates(),
    meta: { skipGlobalErrorHandler: true },
    enabled: !isRunningAsFlatpak && !import.meta.env.DEV,
    staleTime: STALE_TIME_UPDATER,
    gcTime: GC_TIME_UPDATER,
    refetchInterval:
      isRunningAsFlatpak || import.meta.env.DEV ? false : STALE_TIME_UPDATER,
    // The check pauses while the app is minimized or in the tray.
    refetchOnWindowFocus: true,
    refetchOnReconnect: false,
    retry: 2,
    retryDelay: 5000,
  });

  const updateAvailable = !!nativeUpdate && !isError;

  const installUpdate = () => {
    if (nativeUpdate) startUpdate(nativeUpdate);
  };

  const {
    mutate: checkForUpdates,
    reset: resetCheck,
    data: checkedUpdate,
    isPending: isCheckForUpdatesPending,
  } = useMutation({
    mutationFn: async (): Promise<AppUpdate | null> => {
      return queryClient.fetchQuery({
        queryKey: NATIVE_UPDATES_QUERY_KEY,
        queryFn: () => checkForAppUpdates(),
        staleTime: 0,
        networkMode: "always",
        meta: { skipGlobalErrorHandler: true },
      });
    },
    onSuccess: (result) => {
      // The toast already belongs to the running install.
      if (isInstallRunning()) return;
      if (result) {
        showAppUpdateAvailable(result, () => startUpdate(result));
      } else if (showsLatestVersion) {
        // An error from an earlier check no longer applies.
        toast.dismiss(APP_UPDATE_TOAST_ID);
      } else {
        toast.info(t("about.latestVersion"), { id: APP_UPDATE_TOAST_ID });
      }
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (checkError) => {
      if (!isInstallRunning()) showAppUpdateError(checkError);
    },
  });

  const isLatestVersion =
    showsLatestVersion && checkedUpdate === null && !isInstalling;
  useResetAfter(isLatestVersion, resetCheck, LATEST_VERSION_MS);

  return {
    updateAvailable,
    isLatestVersion,
    isRunningAsFlatpak,
    isCheckingForUpdates: isNativeLoading || isCheckForUpdatesPending,
    isError,
    error,
    refetch,
    installUpdate,
    isInstallingUpdate: isInstalling,
    checkForUpdates,
  };
};
