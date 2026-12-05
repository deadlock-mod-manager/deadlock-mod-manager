import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FileSelectorDialog } from "@/components/downloads/file-selector-dialog";
import { chooseSharedVariant } from "@/lib/squads/reception";
import type { ModFileTree } from "@/types/mods";

type ChooseSharedVariantButtonProps = {
  remoteId: string;
  modName: string;
  tree: ModFileTree;
  label?: string;
  onChosen?: () => void;
};

export const ChooseSharedVariantButton = ({
  remoteId,
  modName,
  tree,
  label,
  onChosen,
}: ChooseSharedVariantButtonProps) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} size='sm' variant='ghost'>
        {label ?? t("squads.member.chooseVariant")}
      </Button>
      <FileSelectorDialog
        fileTree={tree}
        isOpen={open}
        modName={modName}
        onCancel={() => setOpen(false)}
        onConfirm={(chosen) => {
          setOpen(false);
          chooseSharedVariant(remoteId, chosen);
          onChosen?.();
        }}
        onOpenChange={setOpen}
      />
    </>
  );
};
