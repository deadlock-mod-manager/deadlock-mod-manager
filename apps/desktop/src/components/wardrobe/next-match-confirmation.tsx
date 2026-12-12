import { LightningIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { SquadConfirmDialog } from "@/components/squads/squad-confirm-dialog";
import { usePersistedStore } from "@/lib/store";

interface NextMatchConfirmationProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const NextMatchConfirmation = ({
  open,
  onOpenChange,
}: NextMatchConfirmationProps) => {
  const { t } = useTranslation();
  const setEnabled = usePersistedStore((state) => state.setHotSwapEnabled);
  return (
    <SquadConfirmDialog
      actionLabel={t("squads.advanced.hotSwapConfirmAction")}
      description={t("squads.advanced.hotSwapConfirmDescription")}
      icon={<LightningIcon />}
      onConfirm={() => setEnabled(true)}
      onOpenChange={onOpenChange}
      open={open}
      title={t("squads.advanced.hotSwapConfirmTitle")}
    />
  );
};
