import { PencilSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { AdvancedButton } from "./advanced-button";
import { AdvancedGroup } from "./advanced-group";
import { AdvancedRow } from "./advanced-row";
import { AdvancedSwitchRow } from "./advanced-switch-row";
import { EditMainHeroesDialog } from "./edit-main-heroes-dialog";
import { useSquadsSession } from "./squads-session-context";

export const AdvancedSharing = () => {
  const { t } = useTranslation();
  const { steamId } = useSquadsSession();
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const setShareSkins = usePersistedStore((state) => state.setShareSkins);
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const [editOpen, setEditOpen] = useState(false);
  const noMains = mainHeroes.length === 0;

  return (
    <AdvancedGroup
      id='squads-settings-sharing'
      title={t("squads.settings.groups.sharing")}>
      <AdvancedSwitchRow
        checked={shareSkins}
        description={t(
          noMains
            ? "squads.settings.shareSkins.descriptionAll"
            : "squads.settings.shareSkins.description",
        )}
        id='squads-settings-share-skins'
        onCheckedChange={setShareSkins}
        title={t("squads.settings.shareSkins.title")}
      />
      <AdvancedRow
        control={
          <AdvancedButton
            icon={PencilSimpleIcon}
            id='squads-edit-main-heroes'
            onClick={() => setEditOpen(true)}>
            {t("squads.settings.mainHeroes.edit")}
          </AdvancedButton>
        }
        description={
          noMains ? t("squads.settings.mainHeroes.none") : mainHeroes.join(", ")
        }
        title={t("squads.settings.mainHeroes.title")}
      />
      <EditMainHeroesDialog
        onOpenChange={setEditOpen}
        open={editOpen}
        steamId={steamId}
      />
    </AdvancedGroup>
  );
};
