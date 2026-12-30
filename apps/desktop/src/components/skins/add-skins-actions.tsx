import { Button } from "@deadlock-mods/ui/components/button";
import { PackagePlus, Plus } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";

interface AddSkinsActionsProps {
  hero: string;
  /** Nothing else is on the page yet, so browsing is the main action. */
  primary?: boolean;
  onBrowse: () => void;
  onAssign: () => void;
}

export const AddSkinsActions = ({
  hero,
  primary = false,
  onBrowse,
  onAssign,
}: AddSkinsActionsProps) => {
  const { t } = useTranslation();
  return (
    <div className='flex flex-wrap items-center gap-2'>
      <Button
        icon={<Plus />}
        onClick={onBrowse}
        size='sm'
        variant={primary ? "default" : "outline"}>
        {t("skins.browseSkinsFor", { hero })}
      </Button>
      <Button
        className='text-muted-foreground'
        icon={<PackagePlus />}
        onClick={onAssign}
        size='sm'
        variant='ghost'>
        {t("skins.assignMod")}
      </Button>
    </div>
  );
};
