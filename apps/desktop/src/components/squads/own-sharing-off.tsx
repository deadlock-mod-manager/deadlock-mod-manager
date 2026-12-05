import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";

export const OwnSharingOff = () => {
  const { t } = useTranslation();
  const setShareSkins = usePersistedStore((state) => state.setShareSkins);

  return (
    <div className='flex flex-wrap items-center gap-2'>
      <p className='text-muted-foreground text-sm'>
        {t("squads.member.ownSharingOff")}
      </p>
      <Button onClick={() => setShareSkins(true)} size='sm' variant='outline'>
        {t("squads.member.shareMySkins")}
      </Button>
    </div>
  );
};
