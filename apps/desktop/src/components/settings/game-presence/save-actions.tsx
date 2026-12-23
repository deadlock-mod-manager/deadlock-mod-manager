import { Button } from "@deadlock-mods/ui/components/button";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { FloppyDiskIcon, TrashIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { usePresetNames } from "@/components/settings/game-presence/use-preset-names";
import type { PresenceDraft } from "@/hooks/use-presence-draft";
import { usePresenceHeroes } from "@/hooks/use-presence-heroes";
import { findSetupProblem } from "@/lib/game-presence/setup";

export const SaveActions = ({ draft }: { draft: PresenceDraft }) => {
  const { t } = useTranslation();
  const { saveAsNew } = usePresetNames(draft);
  const { data: heroes = [] } = usePresenceHeroes();
  const problem = draft.isEdited ? findSetupProblem(draft.setup) : null;

  const save = () => {
    if (draft.activeId === null) return saveAsNew();
    draft.saveTo(draft.activeId);
    toast.success(t("gamePresence.templatesSaved"));
  };

  const problemText = () => {
    if (problem === null) return null;
    if (problem.kind === "button") {
      return t("gamePresence.problems.button", { number: problem.index + 1 });
    }
    const phase = t(`gamePresence.phases.${problem.phase}`);
    const { heroCodename } = problem;
    return heroCodename === null
      ? t("gamePresence.problems.image", { phase })
      : t("gamePresence.problems.heroImage", {
          phase,
          hero:
            heroes.find((hero) => hero.codename === heroCodename)?.name ??
            heroCodename,
        });
  };

  return (
    <div className='flex flex-col gap-1.5 xl:items-end'>
      <div className='flex flex-wrap gap-2'>
        <Button
          disabled={!draft.isEdited}
          icon={<TrashIcon aria-hidden />}
          onClick={draft.discard}
          size='sm'
          variant='outline'>
          {t("gamePresence.discardChanges")}
        </Button>
        <Button
          disabled={!draft.isEdited || problem !== null}
          icon={<FloppyDiskIcon aria-hidden />}
          onClick={save}
          size='sm'>
          {t("gamePresence.saveTemplates")}
        </Button>
      </div>
      {problem && (
        <p className='text-destructive text-xs' role='status'>
          {problemText()}
        </p>
      )}
    </div>
  );
};
