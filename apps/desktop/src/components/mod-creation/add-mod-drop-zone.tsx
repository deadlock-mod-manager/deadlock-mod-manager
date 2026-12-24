import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { UploadSimple } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { useFileDrop } from "@/hooks/use-file-drop";
import type { DetectedSource } from "@/lib/file-utils";
import { cn } from "@/lib/utils";

interface AddModDropZoneProps {
  onSource: (source: DetectedSource) => void;
}

/** The dialog's first step: files dropped here or picked from disk. */
export const AddModDropZone = ({ onSource }: AddModDropZoneProps) => {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const { isDragging, dragHandlers, openTauriFilePicker } = useFileDrop(
    onSource,
    setError,
  );

  const pickFiles = () => {
    setError(null);
    openTauriFilePicker();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("addMods.title")}</DialogTitle>
        <DialogDescription>{t("addMods.cardDescription")}</DialogDescription>
      </DialogHeader>
      <div
        aria-describedby={error ? errorId : undefined}
        aria-label={t("addMods.dropAreaText")}
        className={cn(
          "flex h-48 w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-md border border-dashed text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          isDragging
            ? "border-primary bg-primary/5"
            : "hover:border-foreground/30 hover:bg-muted/40",
        )}
        onClick={pickFiles}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          pickFiles();
        }}
        role='button'
        tabIndex={0}
        {...dragHandlers}
        onDrop={(event) => {
          setError(null);
          dragHandlers.onDrop(event);
        }}>
        <span className='flex size-11 items-center justify-center rounded-full bg-muted'>
          <UploadSimple
            className={cn(
              "size-5",
              isDragging ? "text-primary" : "text-muted-foreground",
            )}
          />
        </span>
        <span className='space-y-1'>
          <span className='block font-medium text-sm'>
            {t("addMods.dropAreaText")}
          </span>
          <span className='block text-muted-foreground text-xs'>
            {t("addMods.supportedFormats")}
          </span>
        </span>
      </div>
      {error && <InlineMessage id={errorId} title={error} />}
    </>
  );
};
