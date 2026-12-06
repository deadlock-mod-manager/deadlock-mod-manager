import { PencilSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { AdvancedButton } from "./advanced-button";
import { AdvancedGroup } from "./advanced-group";
import { AdvancedRow } from "./advanced-row";
import { AdvancedSwitchRow } from "./advanced-switch-row";
import { EditMainHeroesDialog } from "./edit-main-heroes-dialog";

type AdvancedSharingProps = {
  /** Null while signed out. */
  steamId: string | null;
};

export const AdvancedSharing = ({ steamId }: AdvancedSharingProps) => {
  const { t } = useTranslation();
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const setShareSkins = usePersistedStore((state) => state.setShareSkins);
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const [editOpen, setEditOpen] = useState(false);
  const noMains = mainHeroes.length === 0;

  return (
    <AdvancedGroup
      id='squads-settings-sharing'
      title={t("squads.redesign.c.groups.sharing")}>
      <AdvancedSwitchRow
        checked={shareSkins}
        description={t(
          noMains
            ? "squads.redesign.c.shareSkins.descriptionAll"
            : "squads.redesign.c.shareSkins.description",
        )}
        id='squads-settings-share-skins'
        onCheckedChange={setShareSkins}
        title={t("squads.redesign.c.shareSkins.title")}
      />
      <AdvancedRow
        control={
          <AdvancedButton
            icon={PencilSimpleIcon}
            id='squads-edit-main-heroes'
            onClick={() => setEditOpen(true)}>
            {t("squads.redesign.c.mainHeroes.edit")}
          </AdvancedButton>
        }
        description={
          noMains
            ? t("squads.redesign.c.mainHeroes.none")
            : mainHeroes.join(", ")
        }
        title={t("squads.redesign.c.mainHeroes.title")}
      />
      <EditMainHeroesDialog
        onOpenChange={setEditOpen}
        open={editOpen}
        steamId={steamId}
      />
    </AdvancedGroup>
  );
};
