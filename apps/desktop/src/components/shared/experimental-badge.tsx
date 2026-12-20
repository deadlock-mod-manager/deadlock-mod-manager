import { Badge } from "@deadlock-mods/ui/components/badge";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

export const FeatureBadge = ({ children }: { children: ReactNode }) => (
  <Badge
    className='px-1.5 py-0 text-[10px] uppercase tracking-wide'
    variant='outline'>
    {children}
  </Badge>
);

export const ExperimentalBadge = () => {
  const { t } = useTranslation();
  return <FeatureBadge>{t("optionalFeatures.experimentalBadge")}</FeatureBadge>;
};
