import { Button } from "@deadlock-mods/ui/components/button";
import { CheckIcon, GlobeIcon, PackageIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { usePersistedStore } from "@/lib/store";
import type { NativeSourceListing } from "@/types/generated/NativeSourceListing";

const hostOf = (url: string | null) => (url ? new URL(url).host : null);

/** A hosted mod pack; its mod page runs the download and the file picker. */
export const PerformancePackCard = ({
  listing,
}: {
  listing: NativeSourceListing;
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const installed = usePersistedStore((state) =>
    state.localMods.some((mod) => mod.remoteId === listing.remoteId),
  );
  const components = listing.release?.installation.components.length ?? 0;
  const host = hostOf(listing.homepageUrl);

  return (
    <article className='flex h-full flex-col gap-3 rounded-lg border bg-card p-4'>
      <div className='flex items-center justify-between gap-3'>
        <span className='inline-flex items-center gap-1.5 font-semibold text-primary text-xs uppercase tracking-wide'>
          <PackageIcon aria-hidden />
          {t("performance.configs.packs.label")}
        </span>
        {host && (
          <span className='flex shrink-0 items-center gap-1.5 text-muted-foreground text-xs [&_svg]:size-3.5 [&_svg]:shrink-0'>
            <GlobeIcon aria-hidden />
            {host}
          </span>
        )}
      </div>
      <div className='min-w-0'>
        <h3 className='truncate font-semibold text-base' title={listing.title}>
          {listing.title}
        </h3>
        {listing.author && (
          <p className='truncate text-muted-foreground text-xs'>
            {t("performance.configs.by", { author: listing.author })}
          </p>
        )}
      </div>
      <p className='line-clamp-2 text-muted-foreground text-sm'>
        {listing.description?.split("\n\n")[0]}
      </p>
      <p className='flex items-center gap-1.5 text-muted-foreground text-xs tabular-nums'>
        <PackageIcon aria-hidden className='size-3.5 shrink-0' />
        {t("performance.configs.packs.mods", { count: components })}
      </p>
      <div className='mt-auto flex justify-end pt-1'>
        <Button
          icon={installed ? <CheckIcon aria-hidden /> : undefined}
          onClick={() => navigate(`/mods/${listing.remoteId}`)}
          size='sm'
          variant='outline'>
          {installed
            ? t("performance.configs.packs.installed")
            : t("performance.configs.packs.view")}
        </Button>
      </div>
    </article>
  );
};
