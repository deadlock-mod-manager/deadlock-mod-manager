import { Button } from "@deadlock-mods/ui/components/button";
import { Empty } from "@deadlock-mods/ui/components/empty";
import { PackagePlus, Plus } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { HeroSectionHeader } from "@/components/skins/hero-section-header";

interface HeroSkinsEmptyProps {
  hero: string;
  disabled: boolean;
  onBrowseSkins: () => void;
  onAssignMod: () => void;
}

export const HeroSkinsEmpty = ({
  hero,
  disabled,
  onBrowseSkins,
  onAssignMod,
}: HeroSkinsEmptyProps) => {
  const { t } = useTranslation();

  return (
    <section className='flex flex-col gap-3'>
      <HeroSectionHeader
        action={
          <Button
            className='h-7 px-2.5 text-muted-foreground'
            disabled={disabled}
            icon={<PackagePlus />}
            onClick={onAssignMod}
            size='sm'
            variant='ghost'>
            {t("skins.assignMod")}
          </Button>
        }
        title={t("skins.skinsSection")}
      />
      <Empty className='rounded-xl border py-12 md:px-6'>
        <Button
          className='text-muted-foreground'
          disabled={disabled}
          icon={<Plus />}
          onClick={onBrowseSkins}
          variant='ghost'>
          {t("skins.browseSkinsFor", { hero })}
        </Button>
      </Empty>
    </section>
  );
};
