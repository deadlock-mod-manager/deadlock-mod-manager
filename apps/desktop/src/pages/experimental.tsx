import { useTranslation } from "react-i18next";
import { FeatureFlagsSettings } from "@/components/settings/feature-flags-settings";
import PageTitle from "@/components/shared/page-title";

const Experimental = () => {
  const { t } = useTranslation();
  return (
    <div className='flex h-full min-h-0 flex-col'>
      <PageTitle
        className='shrink-0 px-4 pb-4'
        subtitle={t("featureFlags.description")}
        title={t("settings.experimental")}
      />
      <div className='min-h-0 flex-1 overflow-y-auto px-4 pb-7'>
        <FeatureFlagsSettings />
      </div>
    </div>
  );
};

export default Experimental;
