import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowRightIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

export const OpenInStoreLink = ({ to }: { to: string }) => {
  const { t } = useTranslation();
  return (
    <Button asChild className='gap-1' size='text' variant='link'>
      <Link to={to}>
        {t("sourceDirectory.openInStore")}
        <ArrowRightIcon
          aria-hidden
          className='size-3.5 transition-transform duration-300 ease-[var(--ease-dmm-smooth)] group-hover:translate-x-0.5'
        />
      </Link>
    </Button>
  );
};
