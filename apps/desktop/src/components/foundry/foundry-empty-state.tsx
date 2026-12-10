import {
  ArrowSquareOutIcon,
  FireIcon,
  InfoIcon,
  PaintBrushIcon,
} from "@phosphor-icons/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";
import { useBuilderPrompt, useBuilderSites } from "@/hooks/use-forge-bridge";
import { COMMISSIONS_URL } from "@/lib/constants";
import logger from "@/lib/logger";
import { FoundrySkinPicker } from "./foundry-skin-picker";
import { SkinBenchPanel } from "./skin-bench-panel";

const openExternal = (url: string, label: string) => {
  openUrl(url).catch((error) => {
    logger.withError(error).error(`[Foundry] Could not open ${label}`);
  });
};

const ExternalLink = ({
  icon,
  title,
  description,
  domain,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  domain: string;
  onClick: () => void;
}) => (
  <button
    className='flex w-full gap-3 rounded-lg border bg-card p-3.5 text-left transition-colors hover:border-primary/60'
    onClick={onClick}
    type='button'>
    <span className='flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[7px] bg-secondary text-secondary-foreground'>
      {icon}
    </span>
    <span className='flex min-w-0 flex-col gap-[3px]'>
      <span className='flex items-center gap-1.5 font-semibold text-[13px]'>
        {title}
        <ArrowSquareOutIcon className='h-[13px] w-[13px] text-muted-foreground' />
      </span>
      <span className='text-muted-foreground text-xs leading-[1.4]'>
        {description}
      </span>
      <span className='font-mono text-[11px] text-muted-foreground/70'>
        {domain}
      </span>
    </span>
  </button>
);

/**
 * The Foundry's start page: the skin picker is the page, with the community's
 * other skin sources beside it.
 */
export const FoundryEmptyState = () => {
  const { t } = useTranslation();
  const { data: builders } = useBuilderSites();
  const forge = builders?.find((site) => site.id === "deadlockforge");
  const prompt = useBuilderPrompt();

  return (
    <div className='flex h-full w-full gap-7'>
      <div className='flex min-w-0 flex-1 flex-col gap-4'>
        <div className='shrink-0 space-y-1'>
          <h1 className='font-semibold text-[22px]'>{t("foundry.title")}</h1>
          <p className='text-[13px] text-muted-foreground'>
            {t("foundry.picker.subtitle")}
          </p>
        </div>
        <FoundrySkinPicker className='flex-1' />
      </div>

      <aside className='flex w-72 shrink-0 flex-col gap-3 pt-[62px]'>
        <p className='font-semibold text-[10px] text-muted-foreground uppercase tracking-[0.08em]'>
          {t("foundry.picker.moreWays")}
        </p>
        {forge && (
          <ExternalLink
            description={t("foundry.picker.forgeDescription")}
            domain={new URL(forge.homepage).host}
            icon={<FireIcon className='h-[17px] w-[17px]' weight='duotone' />}
            onClick={async () => {
              await prompt(forge, true);
              openExternal(forge.homepage, forge.name);
            }}
            title={t("foundry.empty.forgeTitle")}
          />
        )}
        <ExternalLink
          description={t("foundry.picker.commissionsDescription")}
          domain='commissions.deadlockmods.app'
          icon={
            <PaintBrushIcon className='h-[17px] w-[17px]' weight='duotone' />
          }
          onClick={() => openExternal(COMMISSIONS_URL, "Commissions")}
          title={t("foundry.empty.commissionsTitle")}
        />
        <p className='flex gap-2 px-0.5 py-1 text-[11px] text-muted-foreground/70 leading-[1.4]'>
          <InfoIcon className='mt-px h-[13px] w-[13px] shrink-0' />
          {t("foundry.picker.scope")}
        </p>
        <SkinBenchPanel />
      </aside>
    </div>
  );
};
