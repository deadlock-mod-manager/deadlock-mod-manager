import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { MainHeroesPicker } from "./main-heroes-picker";

type EditMainHeroesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  steamId: string | null;
};

export const EditMainHeroesDialog = ({
  open,
  onOpenChange,
  steamId,
}: EditMainHeroesDialogProps) => {
  const { t } = useTranslation();
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const mainPriorities = usePersistedStore((state) => state.mainPriorities);
  const setMainHeroes = usePersistedStore((state) => state.setMainHeroes);

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className='max-h-[90vh] overflow-y-auto sm:max-w-2xl'>
        <DialogHeader>
          <DialogTitle>{t("squads.advanced.mainHeroes")}</DialogTitle>
          <DialogDescription>
            {t("squads.advanced.mainHeroesIntro")}
          </DialogDescription>
        </DialogHeader>
        <MainHeroesPicker
          onChange={(roster) => setMainHeroes(roster.heroes, roster.priorities)}
          scrollable
          steamId={steamId}
          value={{ heroes: mainHeroes, priorities: mainPriorities }}
        />
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>
            {t("squads.advanced.mainHeroesDone")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
