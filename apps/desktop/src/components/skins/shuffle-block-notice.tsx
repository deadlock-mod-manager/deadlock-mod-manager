import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChooseSharedVariantDialog } from "@/components/squads/choose-shared-variant-dialog";
import type { ShuffleBlock } from "@/lib/mods/hero-shuffle.types";
import { vpkKey } from "@/lib/mods/mod-variants";
import { usePersistedStore } from "@/lib/store";
import type { LocalMod } from "@/types/mods";

interface ShuffleBlockNoticeProps {
  mod: LocalMod;
  block: ShuffleBlock;
  onVersionChosen: () => void;
}

/** Why a skin can't shuffle, with the version picker when that solves it. */
export const ShuffleBlockNotice = ({
  mod,
  block,
  onVersionChosen,
}: ShuffleBlockNoticeProps) => {
  const { t } = useTranslation();
  const setChosenVpks = usePersistedStore((state) => state.setChosenVpks);
  const [choosing, setChoosing] = useState(false);
  const tree = mod.installedFileTree;

  if (block === "criticalPaths" || !tree) {
    return <span>{t("skins.shuffle.needsConfirmation")}</span>;
  }
  return (
    <>
      <Button
        className='h-auto p-0 font-semibold text-xs'
        onClick={() => setChoosing(true)}
        variant='link'>
        {t("skins.shuffle.chooseVersion")}
      </Button>
      {choosing && (
        <ChooseSharedVariantDialog
          modName={mod.name}
          onConfirm={(chosen) => {
            setChoosing(false);
            setChosenVpks(
              mod.remoteId,
              chosen.files.filter((file) => file.is_selected).map(vpkKey),
            );
            onVersionChosen();
          }}
          onOpenChange={setChoosing}
          open
          tree={tree}
        />
      )}
    </>
  );
};
