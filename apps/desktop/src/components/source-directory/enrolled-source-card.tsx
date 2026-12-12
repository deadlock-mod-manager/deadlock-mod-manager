import { Badge } from "@deadlock-mods/ui/components/badge";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { nativeSourceCatalogQuery } from "@/lib/mod-sources";
import { enrolledSourceEntry } from "@/lib/source-directory/utils";
import type { NativeSourceSummary } from "@/types/generated/NativeSourceSummary";
import { OpenInStoreLink } from "./open-in-store-link";
import { SourceCard } from "./source-card";

export const EnrolledSourceCard = ({
  source,
}: {
  source: NativeSourceSummary;
}) => {
  const { t } = useTranslation();
  const listings = useQuery({
    ...nativeSourceCatalogQuery(source.key, ""),
    enabled: source.enabled,
    staleTime: 30_000,
  });
  const storePath = `/mods?source=${encodeURIComponent(source.key)}`;
  return (
    <SourceCard
      action={<OpenInStoreLink to={storePath} />}
      badge={
        !source.enabled && (
          <Badge
            className='shrink-0 px-1.5 py-0 font-normal text-[11px] text-muted-foreground'
            variant='outline'>
            {t("modSources.sourceDisabled")}
          </Badge>
        )
      }
      entry={enrolledSourceEntry(source, listings.data ?? [])}
      label={t("sourceDirectory.openNamedInStore", {
        name: source.descriptor.name,
      })}
      to={storePath}
    />
  );
};
