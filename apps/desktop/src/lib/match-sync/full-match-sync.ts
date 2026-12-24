import { toast } from "@deadlock-mods/ui/components/sonner";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { TFunction } from "i18next";
import type {
  MatchSyncProgress,
  MatchSyncStatus,
} from "@/hooks/use-match-sync";
import { reportResult } from "@/lib/report-result";
import logger from "@/lib/logger";
import { DEFAULT_QUOTA_LIMIT } from "@/lib/match-sync/constants";

const FULL_SYNC_TOAST_ID = "full-match-sync";
const STATUS_POLL_MS = 2000;

type AccountProgress = MatchSyncProgress["progress"];

let stoppedByUser = false;

/** The backend sends no event for the end of a sync, only for each account. */
const waitUntilStopped = async (): Promise<MatchSyncStatus> => {
  for (;;) {
    const status = await invoke<MatchSyncStatus>("get_match_sync_status");
    if (!status.fullSyncRunning) return status;
    await new Promise((resolve) => setTimeout(resolve, STATUS_POLL_MS));
  }
};

const showResult = (
  accounts: AccountProgress[],
  errors: string[],
  status: MatchSyncStatus,
  t: TFunction,
) => {
  const id = FULL_SYNC_TOAST_ID;
  if (stoppedByUser || !status.enabled) {
    toast.dismiss(id);
    return;
  }
  if (errors.length > 0) {
    reportResult("error", t("matchSync.fullSync.failed"), {
      id,
      description: [...new Set(errors)].join("\n"),
    });
    return;
  }

  const fetched = accounts.reduce((sum, account) => sum + account.fetched, 0);
  if (fetched === 0 && accounts.some((account) => account.rateLimited)) {
    reportResult("warning", t("matchSync.fullSync.rateLimited"), { id });
    return;
  }
  if (accounts.some((account) => account.quotaReached)) {
    const limit = status.accounts[0]?.quotaLimit ?? DEFAULT_QUOTA_LIMIT;
    reportResult(
      "info",
      t("matchSync.fullSync.doneQuota", { fetched, limit }),
      { id },
    );
    return;
  }
  const caughtUp = status.accounts.every(
    (account) =>
      account.excluded || (account.fullSyncComplete && !account.gcUnavailable),
  );
  if (!caughtUp) {
    reportResult("warning", t("matchSync.fullSync.incomplete", { fetched }), {
      id,
    });
  } else if (fetched > 0) {
    reportResult("success", t("matchSync.fullSync.done", { fetched }), { id });
  } else {
    reportResult("success", t("matchSync.fullSync.nothingNew"), { id });
  }
};

/**
 * Starts a full sync and reports how it ended, whichever page is open. It can
 * run for over an hour, so the first toast closes by itself in the meantime.
 */
export const startFullMatchSync = async (t: TFunction): Promise<void> => {
  // A background pass may still be reporting when the sync starts. The sync
  // reports every account again, which replaces those numbers.
  const accounts = new Map<string, AccountProgress>();
  const errors: string[] = [];
  const listeners = await Promise.all([
    listen<MatchSyncProgress>("match-sync-progress", ({ payload }) => {
      accounts.set(payload.accountName, payload.progress);
    }),
    listen<{ message: string }>("match-sync-error", ({ payload }) => {
      errors.push(payload.message);
    }),
  ]);
  const stopListening = () => {
    for (const stop of listeners) stop();
  };

  try {
    await invoke("start_full_match_sync");
  } catch (error) {
    stopListening();
    throw error;
  }
  stoppedByUser = false;
  toast.info(t("matchSync.fullSync.started"), { id: FULL_SYNC_TOAST_ID });

  void waitUntilStopped()
    .then((status) => showResult([...accounts.values()], errors, status, t))
    .catch((error) =>
      logger.withError(error).error("Lost track of the full match sync"),
    )
    .finally(stopListening);
};

export const cancelFullMatchSync = async (): Promise<void> => {
  // Set first: the poll can see the sync stop before the call returns.
  stoppedByUser = true;
  try {
    await invoke("cancel_full_match_sync");
  } catch (error) {
    stoppedByUser = false;
    throw error;
  }
};
