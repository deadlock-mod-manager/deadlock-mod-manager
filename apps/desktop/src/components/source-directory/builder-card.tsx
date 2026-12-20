import type { SourceDirectoryEntryDto } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Card } from "@deadlock-mods/ui/components/card";
import { FireIcon, FlagIcon, PlusIcon } from "@phosphor-icons/react";
import { useQueries } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { sourceHost } from "@/lib/source-directory/utils";
import type { BuilderSite } from "@/types/generated/BuilderSite";
import { BuilderActions } from "./builder-actions";
import { ForgePreview } from "./forge-preview";
import { SourceDirectoryIcon } from "./source-directory-icon";
import { SourcePreviewStrip } from "./source-preview-strip";
import { VerifiedBadge } from "./verified-badge";

type BuilderCardProps = {
  onReport: (entry: SourceDirectoryEntryDto) => void;
} & (
  | { site: BuilderSite; entry?: SourceDirectoryEntryDto; onAdd?: never }
  | { site?: never; entry: SourceDirectoryEntryDto; onAdd: () => void }
);

export const BuilderCard = (props: BuilderCardProps) => {
  const { t } = useTranslation();
  const { site, entry, onReport } = props;
  const details = props.site ?? props.entry;
  const previews = [...new Set(details.previewImageUrls)];
  const urls = [
    ...new Set(details.iconUrl ? [...previews, details.iconUrl] : previews),
  ];
  const media = useQueries({
    queries: urls.map((url) => ({
      queryKey: ["builder-image", url],
      queryFn: () => invoke<string>("builder_image", { url }),
      retry: false,
      staleTime: Infinity,
      meta: { skipGlobalErrorHandler: true },
    })),
  });
  const image = (url: string) => media[urls.indexOf(url)]?.data;
  const icon = details.iconUrl && image(details.iconUrl);
  const forge = site?.id === "deadlockforge";
  const host = sourceHost(
    props.site ? props.site.origins[0] : props.entry.origin,
  );
  const description =
    details.description ??
    t(forge ? "builders.forgeDescription" : "builders.siteDescription");
  return (
    <Card className='flex min-w-0 flex-col overflow-hidden shadow-none'>
      {forge ? (
        <ForgePreview />
      ) : (
        <SourcePreviewStrip
          className='h-auto aspect-[3/1] max-h-56 min-h-28 w-full'
          urls={previews.flatMap((url) => image(url) ?? [])}
        />
      )}
      <div className='flex flex-1 flex-col gap-3 px-4 pb-4'>
        <div className='flex min-w-0 items-start gap-3'>
          {forge ? (
            <span className='-mt-6 relative flex size-12 shrink-0 items-center justify-center rounded-md border border-border/60 bg-card ring-4 ring-card'>
              <FireIcon
                aria-hidden
                className='size-7 text-primary'
                weight='duotone'
              />
            </span>
          ) : (
            <SourceDirectoryIcon
              className='-mt-6 relative size-12 bg-card ring-4 ring-card'
              name={details.name}
              iconUrl={icon ?? null}
            />
          )}
          <div className='min-w-0 flex-1 pt-1.5'>
            <h2 className='truncate font-semibold' title={details.name}>
              {details.name}
            </h2>
            <div className='flex items-center gap-2 text-muted-foreground text-xs'>
              <span className='truncate' title={host}>
                {host}
              </span>
              {entry?.verified && <VerifiedBadge />}
            </div>
          </div>
          {entry && (
            <Button
              variant='ghost'
              size='sm'
              className='mt-1 text-muted-foreground'
              onClick={() => onReport(entry)}
              aria-label={t("sourceDirectory.reportTitle", {
                name: entry.name,
              })}>
              <FlagIcon aria-hidden />
            </Button>
          )}
        </div>
        <p className='line-clamp-3 break-words text-muted-foreground text-sm'>
          {description}
        </p>
        <div className='mt-auto flex flex-wrap items-center justify-between gap-2 pt-1'>
          {props.site ? (
            <BuilderActions site={props.site} />
          ) : (
            <Button className='ml-auto' size='sm' onClick={props.onAdd}>
              <PlusIcon aria-hidden />
              {t("builders.add")}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
};
