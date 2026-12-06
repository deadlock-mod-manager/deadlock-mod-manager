import { Button } from "@deadlock-mods/ui/components/button";
import { HardDrivesIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SquadsSetup } from "./squads-setup";

export const SquadsIntroOwnServer = ({
  savedAddressInvalid,
}: {
  savedAddressInvalid: boolean;
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(savedAddressInvalid);

  return (
    <div className='flex flex-col gap-4'>
      <p className='flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground'>
        <HardDrivesIcon aria-hidden className='size-4' />
        {t("squads.redesign.a.intro.ownServer.lead")}
        <Button
          aria-expanded={open}
          className='h-auto p-0 font-semibold text-[13px]'
          onClick={() => setOpen((shown) => !shown)}
          variant='link'>
          {t("squads.redesign.a.intro.ownServer.link")}
        </Button>
      </p>
      {open && <SquadsSetup savedAddressInvalid={savedAddressInvalid} />}
    </div>
  );
};
