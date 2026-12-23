import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
} from "react";
import { useTranslation } from "react-i18next";
import { PROCESSING_TOAST_ID } from "@/lib/processing-toast-id";
import { formatSize } from "@/lib/utils";

interface ProcessingBytes {
  done: number;
  total: number;
}

interface ProgressContextType {
  /**
   * Follows the work in a toast on every page. Pass false before showing the
   * result under PROCESSING_TOAST_ID, which then replaces the progress.
   */
  setProcessing: (
    isProcessing: boolean,
    status?: string,
    bytes?: ProcessingBytes,
  ) => void;
}

const ProgressContext = createContext<ProgressContextType | undefined>(
  undefined,
);

const finishedShare = ({ done, total }: ProcessingBytes) =>
  total > 0 ? done / total : 0;

export const ProgressProvider = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation();
  const processing = useRef(false);

  const setProcessing = useCallback(
    (isProcessing: boolean, status = "", bytes?: ProcessingBytes) => {
      if (isProcessing) {
        toast.loading(status, {
          id: PROCESSING_TOAST_ID,
          description: bytes
            ? t("progress.bytes", {
                done: formatSize(bytes.done),
                total: formatSize(bytes.total),
              })
            : t("progress.pleaseWait"),
          progress: bytes ? finishedShare(bytes) : undefined,
        });
      } else if (processing.current) {
        // Only when still in progress, so a result already shown stays.
        toast.dismiss(PROCESSING_TOAST_ID);
      }
      processing.current = isProcessing;
    },
    [t],
  );

  const contextValue = useMemo(() => ({ setProcessing }), [setProcessing]);

  return (
    <ProgressContext.Provider value={contextValue}>
      {children}
    </ProgressContext.Provider>
  );
};

export const useProgress = () => {
  const context = useContext(ProgressContext);
  if (context === undefined) {
    throw new Error("useProgress must be used within a ProgressProvider");
  }
  return context;
};
