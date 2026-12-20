import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { chooseSharedVariant } from "@/lib/squads/file-choice-store";
import type { ModFileTree } from "@/types/mods";
import { ChooseSharedVariantDialog } from "./choose-shared-variant-dialog";

type ChooseSharedVariantButtonProps = {
  remoteId: string;
  modName: string;
  tree: ModFileTree;
  label?: string;
  className?: string;
  /** The friend who shares the skin; left out for your own skin. */
  memberName?: string;
  variant?: "ghost" | "outline";
  onChosen?: () => void;
};

export const ChooseSharedVariantButton = ({
  remoteId,
  modName,
  tree,
  label,
  className,
  memberName,
  variant = "ghost",
  onChosen,
}: ChooseSharedVariantButtonProps) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        className={className}
        onClick={() => setOpen(true)}
        size='sm'
        variant={variant}>
        {label ?? t("squads.member.chooseVariant")}
      </Button>
      {open && (
        <ChooseSharedVariantDialog
          memberName={memberName}
          modName={modName}
          onConfirm={(chosen) => {
            setOpen(false);
            chooseSharedVariant(remoteId, chosen);
            onChosen?.();
          }}
          onOpenChange={setOpen}
          open
          tree={tree}
        />
      )}
    </>
  );
};
