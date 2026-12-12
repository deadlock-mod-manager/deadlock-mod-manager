import { Button } from "@deadlock-mods/ui/components/button";
import { Card } from "@deadlock-mods/ui/components/card";
import { Label } from "@deadlock-mods/ui/components/label";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { Switch } from "@deadlock-mods/ui/components/switch";
import {
  ArrowSquareOutIcon,
  FireIcon,
  HammerIcon,
} from "@phosphor-icons/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";
import {
  useBuilderAccess,
  useConfirmBuilderAccess,
} from "@/hooks/use-forge-bridge";
import { hasBuilderGrant } from "@/lib/builder-sites";
import logger from "@/lib/logger";
import { sourceHost } from "@/lib/source-directory/utils";
import { usePersistedStore } from "@/lib/store";
import type { BuilderSite } from "@/types/generated/BuilderSite";
import { ForgePreview } from "./forge-preview";

export const BuilderCard = ({ site }: { site: BuilderSite }) => {
  const { t } = useTranslation();
  const access = useBuilderAccess();
  const confirmAccess = useConfirmBuilderAccess();
  const enabled = usePersistedStore((state) =>
    hasBuilderGrant(state.builderGrants, site),
  );
  const forge = site.id === "deadlockforge";
  const host = sourceHost(site.homepage);
  const switchId = `builder-imports-${site.id}`;
  const Icon = forge ? FireIcon : HammerIcon;

  const openBuilder = () => {
    openUrl(site.homepage).catch((error) => {
      logger.withError(error).error("Failed to open builder site");
      toast.error(t("builders.openFailed", { site: site.name, host }));
    });
  };

  const changeAccess = async (checked: boolean) => {
    if (checked && !(await confirmAccess(site))) return;
    access.mutate({ site, enabled: checked });
  };

  return (
    <Card className='flex min-w-0 flex-col overflow-hidden shadow-none'>
      {forge && <ForgePreview />}
      <div className='flex flex-1 flex-col gap-3 p-4 pt-0'>
        <div className='flex min-w-0 items-start gap-3'>
          <span
            className={`relative flex size-12 shrink-0 items-center justify-center rounded-md border border-border/60 bg-card ring-4 ring-card ${forge ? "-mt-6" : "mt-3"}`}>
            <Icon
              aria-hidden
              className='size-7 text-primary'
              weight='duotone'
            />
          </span>
          <div className='min-w-0 pt-1.5'>
            <h2 className='truncate font-semibold'>{site.name}</h2>
            <p className='truncate text-muted-foreground text-xs'>{host}</p>
          </div>
        </div>
        <p className='text-muted-foreground text-sm'>
          {t(forge ? "builders.forgeDescription" : "builders.siteDescription")}
        </p>
        <div className='mt-auto flex flex-wrap items-center justify-between gap-3 pt-1'>
          <div className='flex items-center gap-2'>
            <Switch
              id={switchId}
              aria-label={t("builders.importsFrom", { site: site.name })}
              checked={enabled}
              disabled={access.isPending}
              onCheckedChange={changeAccess}
            />
            <Label className='cursor-pointer text-sm' htmlFor={switchId}>
              {t("builders.imports")}
            </Label>
          </div>
          <Button
            size='sm'
            onClick={openBuilder}
            aria-label={t("builders.openNamed", { site: site.name })}>
            {t("builders.open")}
            <ArrowSquareOutIcon aria-hidden />
          </Button>
        </div>
      </div>
    </Card>
  );
};
