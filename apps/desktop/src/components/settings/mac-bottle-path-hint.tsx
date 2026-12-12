import { platform } from "@tauri-apps/plugin-os";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

interface MacBottlePathHintProps {
  className?: string;
}

/** Deadlock only runs in a Wine bottle on a Mac, and the picker hides Library. */
export const MacBottlePathHint = ({ className }: MacBottlePathHintProps) => {
  const { t } = useTranslation();
  if (platform() !== "macos") return null;
  return (
    <p className={cn("text-muted-foreground text-sm", className)}>
      {t("settings.macBottlePathHint")}
    </p>
  );
};
