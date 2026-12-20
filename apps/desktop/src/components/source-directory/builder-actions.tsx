import { Button } from "@deadlock-mods/ui/components/button";
import { Label } from "@deadlock-mods/ui/components/label";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { Switch } from "@deadlock-mods/ui/components/switch";
import { ArrowSquareOutIcon, TrashIcon } from "@phosphor-icons/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import {
  useBuilderAccess,
  useConfirmBuilderAccess,
} from "@/hooks/use-forge-bridge";
import { hasBuilderGrant } from "@/lib/builder-sites";
import logger from "@/lib/logger";
import { sourceHost } from "@/lib/source-directory/utils";
import { usePersistedStore } from "@/lib/store";
import type { BuilderSite } from "@/types/generated/BuilderSite";

export const BuilderActions = ({ site }: { site: BuilderSite }) => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const access = useBuilderAccess();
  const confirmAccess = useConfirmBuilderAccess();
  const enabled = usePersistedStore((state) =>
    hasBuilderGrant(state.builderGrants, site),
  );
  const switchId = `builder-imports-${site.id}`;
  const host = sourceHost(site.origins[0]);
  const remove = async () => {
    if (
      await confirm({
        title: t("builders.removeTitle", { site: site.name }),
        body: t("builders.removeBody", { host }),
        actionButton: t("builders.remove"),
        cancelButton: t("common.cancel"),
      })
    )
      access.mutate({ site, enabled: false, remove: true });
  };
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
    <>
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
      <div className='flex items-center gap-1'>
        {site.descriptorUrl && (
          <Button
            variant='ghost'
            size='sm'
            disabled={access.isPending}
            aria-label={t("builders.removeTitle", { site: site.name })}
            title={t("builders.remove")}
            onClick={remove}>
            <TrashIcon aria-hidden />
          </Button>
        )}
        <Button
          size='sm'
          onClick={openBuilder}
          aria-label={t("builders.openNamed", { site: site.name })}>
          {t("builders.open")}
          <ArrowSquareOutIcon aria-hidden />
        </Button>
      </div>
    </>
  );
};
