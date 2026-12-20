import { normalizeHero } from "@deadlock-mods/shared";
import { Badge } from "@deadlock-mods/ui/components/badge";
import { Card } from "@deadlock-mods/ui/components/card";
import { CalendarBlankIcon, PlusIcon } from "@phosphor-icons/react";
import { format } from "date-fns";
import { useTranslation } from "react-i18next";
import { NSFWBlur } from "@/components/mod-browsing/nsfw-blur";
import { isNativeSourceImage } from "@/lib/mod-sources";
import { usePersistedStore } from "@/lib/store";
import type { NativeSourceBrowseListing } from "@/types/generated/NativeSourceBrowseListing";

export const SourcePreviewCard = ({
  listing,
}: {
  listing: NativeSourceBrowseListing;
}) => {
  const { t } = useTranslation();
  const nsfwSettings = usePersistedStore((state) => state.nsfwSettings);
  const hero = normalizeHero(listing.hero);
  const image =
    listing.image && isNativeSourceImage(listing.image) ? listing.image : null;

  return (
    <Card className='group h-full overflow-hidden shadow-none'>
      <div className='relative h-40 bg-muted/40'>
        {image && (
          <NSFWBlur
            blurStrength={nsfwSettings.blurStrength}
            className='h-40 w-full'
            disableBlur={nsfwSettings.disableBlur}
            isNSFW={listing.isNsfw === true}>
            <img
              alt={listing.title}
              className='h-40 w-full object-cover'
              decoding='async'
              loading='lazy'
              src={image}
            />
          </NSFWBlur>
        )}
        <div className='pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-center gap-1.5 rounded-md bg-background/85 py-1.5 font-medium text-xs opacity-0 transition-opacity group-hover:opacity-100'>
          <PlusIcon aria-hidden className='size-3.5' />
          {t("sourceDirectory.addToInstall")}
        </div>
      </div>
      <div className='space-y-2 p-3'>
        <p className='truncate font-semibold text-sm' title={listing.title}>
          {listing.title}
        </p>
        <div className='flex items-center justify-between gap-2'>
          {hero ? (
            <Badge className='font-normal' variant='outline'>
              {hero}
            </Badge>
          ) : (
            <span />
          )}
          {listing.updatedAt && (
            <span className='flex shrink-0 items-center gap-1 text-muted-foreground text-xs'>
              <CalendarBlankIcon aria-hidden className='size-3.5' />
              {format(new Date(listing.updatedAt), "MMM d, yyyy")}
            </span>
          )}
        </div>
      </div>
    </Card>
  );
};
