import { useTranslation } from "react-i18next";
import { useBuilderAccess, useBuilderSites } from "@/hooks/use-forge-bridge";
import { hasBuilderGrant } from "@/lib/builder-sites";
import { usePersistedStore } from "@/lib/store";
import { SettingToggleRow } from "./setting-row";

export const BuilderSites = () => {
  const { t } = useTranslation();
  const { data, isError } = useBuilderSites();
  const access = useBuilderAccess();
  const grants = usePersistedStore((state) => state.builderGrants);
  if (isError) return <p role='alert'>{t("builders.unavailable")}</p>;
  if (!data?.length) return null;
  return (
    <section className='space-y-3'>
      <div>
        <h2 className='font-bold text-sm'>{t("builders.settingsTitle")}</h2>
        <p className='text-muted-foreground text-sm'>
          {t("builders.description")}
        </p>
      </div>
      {data.map((site) => (
        <SettingToggleRow
          key={site.id}
          id={`toggle-builder-${site.id}`}
          title={site.name}
          description={site.origins.join(", ")}
          checked={hasBuilderGrant(grants, site)}
          disabled={access.isPending}
          onCheckedChange={(enabled) => access.mutate({ site, enabled })}
        />
      ))}
    </section>
  );
};
