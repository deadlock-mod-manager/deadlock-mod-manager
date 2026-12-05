import { ProviderError } from "@deadlock-mods/common/client-errors";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { Label } from "@deadlock-mods/ui/components/label";
import { Textarea } from "@deadlock-mods/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useHardwareId } from "@/hooks/use-hardware-id";
import { reportSourceDirectoryEntry } from "@/lib/api-client";
import logger from "@/lib/logger";

const MAX_REASON_LENGTH = 500;

interface SourceReportDialogProps {
  entryId: string;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const SourceReportDialog = ({
  entryId,
  name,
  open,
  onOpenChange,
}: SourceReportDialogProps) => {
  const { t } = useTranslation();
  const { hardwareId } = useHardwareId();
  const [reason, setReason] = useState("");
  const report = useMutation({
    mutationFn: async () => {
      if (!hardwareId) {
        throw new ProviderError("No install ID to report the source with");
      }
      return reportSourceDirectoryEntry({
        entryId,
        installId: hardwareId,
        reason: reason.trim() || undefined,
      });
    },
    onError: (error) =>
      logger
        .withMetadata({ feature: "source_directory", entryId })
        .withError(error)
        .error("Failed to report directory source"),
    meta: { skipGlobalErrorHandler: true },
  });
  const status = report.data?.status;

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>
            {t("sourceDirectory.reportTitle", { name })}
          </DialogTitle>
          <DialogDescription>
            {status === "accepted"
              ? t("sourceDirectory.reportAccepted")
              : status === "duplicate"
                ? t("sourceDirectory.reportDuplicate")
                : t("sourceDirectory.reportDescription")}
          </DialogDescription>
        </DialogHeader>
        {status ? (
          <DialogFooter>
            <Button onClick={() => onOpenChange(false)}>
              {t("common.close")}
            </Button>
          </DialogFooter>
        ) : (
          <form
            className='space-y-4'
            onSubmit={(event) => {
              event.preventDefault();
              report.mutate();
            }}>
            <div className='space-y-2'>
              <Label htmlFor='source-report-reason'>
                {t("sourceDirectory.reportReason")}
              </Label>
              <Textarea
                disabled={report.isPending}
                id='source-report-reason'
                maxLength={MAX_REASON_LENGTH}
                onChange={(event) => setReason(event.target.value)}
                placeholder={t("sourceDirectory.reportReasonPlaceholder")}
                rows={3}
                value={reason}
              />
            </div>
            {report.isError && (
              <p className='text-destructive text-sm' role='alert'>
                {t("sourceDirectory.reportFailed")}
              </p>
            )}
            <DialogFooter>
              <Button
                disabled={report.isPending}
                onClick={() => onOpenChange(false)}
                type='button'
                variant='outline'>
                {t("common.cancel")}
              </Button>
              <Button
                disabled={report.isPending}
                isLoading={report.isPending}
                type='submit'
                variant='destructive'>
                {t("sourceDirectory.reportSubmit")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};
