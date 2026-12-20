import { ContextMenuItem } from "@deadlock-mods/ui/components/context-menu";
import { UsersThreeIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import type { SuggestableMod } from "@/lib/squads/suggest-targets";
import { useSuggestTargets } from "@/lib/squads/use-suggest-targets";

/** Lives inside the menu content, so squads are only read while the menu is open. */
export const SuggestToSquadMenuItem = ({
  mod,
  onSuggest,
}: {
  mod: SuggestableMod;
  onSuggest: () => void;
}) => {
  const { t } = useTranslation();
  const context = useSuggestTargets(mod);
  if (!context) return null;

  return (
    <ContextMenuItem onClick={onSuggest}>
      <UsersThreeIcon className='mr-2 h-4 w-4' />
      {t("squads.suggest.action")}
    </ContextMenuItem>
  );
};
