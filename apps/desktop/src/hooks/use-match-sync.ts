import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { matchSyncErrorMessage } from "@/hooks/use-match-sync-toggle";
import {
  cancelFullMatchSync,
  startFullMatchSync,
} from "@/lib/match-sync/full-match-sync";
import { isMatchSyncBuilt } from "@/lib/runtime-bootstrap";

export type AccountStatus = {
  steamId64: number;
  accountId: number;
  accountName: string;
  quotaLimit: number;
  quotaRemaining: number;
  quotaResetAt: number | null;
  fullSyncComplete: boolean;
  gcUnavailable: boolean;
  excluded: boolean;
};

export type MatchSyncStatus = {
  enabled: boolean;
  consentAccepted: boolean;
  fullSyncRunning: boolean;
  sessionFetches: number;
  accounts: AccountStatus[];
};

export type MatchSyncProgress = {
  accountName: string;
  accountIndex: number;
  accountTotal: number;
  progress: {
    fetched: number;
    skipped: number;
    backfilled: number;
    running: boolean;
    quotaReached: boolean;
    rateLimited: boolean;
    quotaRemaining: number;
  };
};

export const MATCH_SYNC_STATUS_KEY = ["match-sync-status"] as const;

export const useMatchSync = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<MatchSyncProgress | null>(null);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: MATCH_SYNC_STATUS_KEY });

  const status = useQuery({
    queryKey: MATCH_SYNC_STATUS_KEY,
    queryFn: (): Promise<MatchSyncStatus> =>
      invoke<MatchSyncStatus>("get_match_sync_status"),
    enabled: isMatchSyncBuilt(),
    // Poll while a full sync is running so the quota/progress stay current.
    refetchInterval: (query) =>
      query.state.data?.fullSyncRunning ? 2000 : false,
  });

  useEffect(() => {
    const unlistenProgress = listen<MatchSyncProgress>(
      "match-sync-progress",
      (event) => {
        setProgress(event.payload);
        if (!event.payload.progress.running) {
          invalidate();
        }
      },
    );
    return () => {
      unlistenProgress.then((fn) => fn());
    };
  }, []);

  // useMatchSyncToggle reports failures of these two.
  const setConsent = useMutation({
    meta: { skipGlobalErrorHandler: true },
    mutationFn: (accepted: boolean) =>
      invoke("set_match_sync_consent", { accepted }),
    onSuccess: invalidate,
  });
  const setEnabled = useMutation({
    meta: { skipGlobalErrorHandler: true },
    mutationFn: (enabled: boolean) =>
      invoke("set_match_sync_enabled", { enabled }),
    onSuccess: invalidate,
  });
  const setAccountExcluded = useMutation({
    meta: { skipGlobalErrorHandler: true },
    mutationFn: (vars: { accountId: number; excluded: boolean }) =>
      invoke("set_match_sync_account_excluded", vars),
    onSuccess: invalidate,
    onError: (error) =>
      toast.error(t("matchSync.changeFailed"), {
        description: matchSyncErrorMessage(error, t),
      }),
  });
  const startFullSync = useMutation({
    meta: { skipGlobalErrorHandler: true },
    mutationFn: () => startFullMatchSync(t),
    onSuccess: invalidate,
    onError: (error) =>
      toast.error(t("matchSync.fullSync.failed"), {
        description: matchSyncErrorMessage(error, t),
      }),
  });
  const cancelFullSync = useMutation({
    mutationFn: cancelFullMatchSync,
    onSuccess: invalidate,
  });

  return {
    status: status.data,
    isLoading: status.isLoading,
    isError: status.isError,
    error: status.error,
    refetch: status.refetch,
    progress,
    setConsent,
    setEnabled,
    setAccountExcluded,
    startFullSync,
    cancelFullSync,
  };
};
