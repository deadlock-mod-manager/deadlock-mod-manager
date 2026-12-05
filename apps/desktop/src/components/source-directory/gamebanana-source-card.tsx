import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import { Card } from "@deadlock-mods/ui/components/card";
import { ArrowRightIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { GameBananaLogo } from "@/components/shared/gamebanana-logo";
import { useGameBananaPreviewImages } from "@/hooks/use-source-directory";
import { SourcePreviewStrip } from "./source-preview-strip";
import { VerifiedBadge } from "./verified-badge";

export const GameBananaSourceCard = () => {
  const { t } = useTranslation();
  const previews = useGameBananaPreviewImages();
  return (
    <Card className='group flex h-full flex-col overflow-hidden border-primary/25 shadow-none transition-colors hover:border-primary/50'>
      <Link
        aria-label={t("sourceDirectory.openInStore")}
        className='flex flex-1 flex-col focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset'
        draggable='false'
        to='/mods'>
        <SourcePreviewStrip urls={previews.data ?? []} />
        <div className='flex flex-1 flex-col gap-3 px-4 pb-4'>
          <div className='flex min-w-0 items-start gap-3'>
            <span
              aria-hidden
              className='-mt-6 relative flex size-12 shrink-0 items-center justify-center rounded-md border border-border/60 bg-card ring-4 ring-card'>
              <GameBananaLogo className='size-8' />
            </span>
            <div className='min-w-0 space-y-0.5 pt-1.5'>
              <p className='truncate font-semibold'>GameBanana</p>
              <p className='flex min-w-0 items-center gap-2 text-muted-foreground text-xs'>
                <span className='truncate'>gamebanana.com</span>
                <Badge
                  className='shrink-0 px-1.5 py-0 font-normal text-[11px] text-muted-foreground'
                  variant='outline'>
                  {t("sourceDirectory.builtIn")}
                </Badge>
                <VerifiedBadge />
              </p>
            </div>
          </div>
          <p className='line-clamp-2 text-muted-foreground text-sm'>
            {t("sourceDirectory.gameBananaDescription")}
          </p>
        </div>
      </Link>
      <div className='flex justify-end px-4 pb-4'>
        <Button asChild className='gap-1' size='text' variant='link'>
          <Link to='/mods'>
            {t("sourceDirectory.openInStore")}
            <ArrowRightIcon
              aria-hidden
              className='size-3.5 transition-transform duration-300 ease-[var(--ease-dmm-smooth)] group-hover:translate-x-0.5'
            />
          </Link>
        </Button>
      </div>
    </Card>
  );
};
