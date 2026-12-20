import { useEffect, useState } from "react";
import {
  type SyncLoginResult,
  subscribeSyncLoginResults,
} from "@/lib/sync/use-sync-auth";

export type SignInFailureReason = Extract<
  SyncLoginResult,
  { outcome: "failed" }
>["reason"];

/** The reason the last browser sign-in to `serverOrigin` failed, until a new attempt starts. */
export const useSignInFailure = (serverOrigin: string) => {
  const [reason, setReason] = useState<SignInFailureReason | null>(null);

  useEffect(
    () =>
      subscribeSyncLoginResults((result) => {
        if (result.server !== serverOrigin) return;
        setReason(result.outcome === "failed" ? result.reason : null);
      }),
    [serverOrigin],
  );

  return { reason, clear: () => setReason(null) };
};
