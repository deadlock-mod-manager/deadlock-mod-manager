import { Badge } from "@deadlock-mods/ui/components/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { SealCheckIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";

export const VerifiedBadge = () => {
  const { t } = useTranslation();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge
          className='shrink-0 gap-1 px-1.5 py-0 font-normal text-[11px] text-muted-foreground'
          variant='outline'>
          <SealCheckIcon aria-hidden className='size-3' weight='fill' />
          {t("sourceDirectory.verified")}
        </Badge>
      </TooltipTrigger>
      <TooltipContent className='max-w-64'>
        {t("sourceDirectory.verifiedHint")}
      </TooltipContent>
    </Tooltip>
  );
};
