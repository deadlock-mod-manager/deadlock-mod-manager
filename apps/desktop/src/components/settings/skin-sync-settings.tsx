import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

export const SkinSyncSettings = () => {
  const { t } = useTranslation();

  return (
    <Button asChild className='w-fit' size='sm' variant='outline'>
      <Link to='/squads'>{t("settings.skinSyncOpenSquads")}</Link>
    </Button>
  );
};
