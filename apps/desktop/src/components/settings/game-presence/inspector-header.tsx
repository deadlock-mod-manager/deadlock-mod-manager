import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";

interface InspectorHeaderProps {
  title: string;
  /** Left out for parts that have no default to return to. */
  onUseDefault?: () => void;
}

export const InspectorHeader = ({
  title,
  onUseDefault,
}: InspectorHeaderProps) => {
  const { t } = useTranslation();
  return (
    <div className='flex h-7 items-center justify-between gap-3'>
      <h4 className='font-semibold text-[17px] text-foreground leading-[22px]'>
        {title}
      </h4>
      {onUseDefault && (
        <Button
          icon={<ArrowCounterClockwiseIcon aria-hidden />}
          onClick={onUseDefault}
          size='sm'
          variant='ghost'>
          {t("gamePresence.useDefault")}
        </Button>
      )}
    </div>
  );
};
