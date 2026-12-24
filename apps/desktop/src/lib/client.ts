import { toast } from "@deadlock-mods/ui/components/sonner";
import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { formatUserError } from "@/lib/format-error";
import i18n from "@/lib/i18n";
import logger from "@/lib/logger";
import { isTauriError } from "@/types/tauri";

export const queryClient = new QueryClient({
  defaultOptions: {
    // Most mutations only touch local files. Offline, the default would hold
    // them back until the connection returns.
    mutations: { networkMode: "always" },
    // The page is hidden while minimized or in the tray. Without this, coming
    // back would refetch every query on screen at once.
    queries: { refetchOnWindowFocus: false },
  },
  queryCache: new QueryCache({
    onError: (error, query) => {
      const skipGlobalError = query.meta?.skipGlobalErrorHandler;
      // A mod GameBanana hid is an expected state the screens render, not a failure.
      const isHiddenMod =
        isTauriError(error) && error.kind === "providerSubmissionUnavailable";
      if (skipGlobalError || isHiddenMod) {
        return;
      }
      logger
        .withError(error)
        .withMetadata({ queryKey: query.queryKey })
        .error("Query failed");
      const { title, description } = formatUserError(error);
      const titleKey = query.meta?.errorTitleKey;
      toast.error(titleKey ? i18n.t(titleKey) : title, {
        description,
      });
    },
  }),
  mutationCache: new MutationCache({
    onError: (error, _, __, mutation) => {
      const skipGlobalError = mutation.options.meta?.skipGlobalErrorHandler;
      if (skipGlobalError) {
        return;
      }
      logger
        .withError(error)
        .withMetadata({ mutationKey: mutation.options.mutationKey })
        .error("Mutation failed");
      const { title, description } = formatUserError(error);
      toast.error(title, { description });
    },
  }),
});
