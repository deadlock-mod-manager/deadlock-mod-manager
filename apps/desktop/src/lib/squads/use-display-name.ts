import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useSteamAccounts } from "@/hooks/use-steam-accounts";
import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { defaultDisplayName } from "./display-name";
import { sendDisplayName, squadsKey } from "./use-squads";

const logger = createLogger("squads");

/**
 * Sends the local Steam name once per server, so squad members see a name
 * instead of a number. The user did not ask for it, so a failure is only logged.
 */
export const useInitialDisplayName = (
  serverOrigin: string,
  steamId: string,
) => {
  const sent = usePersistedStore((state) => state.syncDisplayName);
  const accounts = useSteamAccounts();
  const attempted = useRef(false);
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    mutationFn: (displayName: string) =>
      sendDisplayName(serverOrigin, displayName),
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Could not send the squad display name");
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: squadsKey(serverOrigin) }),
  });

  useEffect(() => {
    if (sent !== null || attempted.current || accounts.isPending) return;
    attempted.current = true;
    const persona = accounts.data?.find(
      (account) => account.steamId64 === steamId,
    )?.personaName;
    mutate(defaultDisplayName(persona, steamId));
  }, [sent, accounts.isPending, steamId]);
};
