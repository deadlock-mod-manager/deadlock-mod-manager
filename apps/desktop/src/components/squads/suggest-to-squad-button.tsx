import { Button } from "@deadlock-mods/ui/components/button";
import { UsersThreeIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { SuggestableMod } from "@/lib/squads/suggest-targets";
import { useSuggestTargets } from "@/lib/squads/use-suggest-targets";
import { PROMPT_OUTLINE_BUTTON } from "./prompt-button-classes";
import { SuggestToSquadDialog } from "./suggest-to-squad-dialog";

export const SuggestToSquadButton = ({
  mod,
}: {
  mod: SuggestableMod & { name: string };
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const context = useSuggestTargets(mod);
  if (!context) return null;

  return (
    <>
      <Button
        className={PROMPT_OUTLINE_BUTTON}
        icon={<UsersThreeIcon className='h-4 w-4' />}
        onClick={() => setOpen(true)}
        variant='outline'>
        {t("squads.suggest.action")}
      </Button>
      <SuggestToSquadDialog mod={mod} onOpenChange={setOpen} open={open} />
    </>
  );
};
