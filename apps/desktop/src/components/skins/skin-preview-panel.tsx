import { Button } from "@deadlock-mods/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@deadlock-mods/ui/components/empty";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { ArrowClockwiseIcon, WarningIcon, XIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AnimatedModelPreview } from "@/components/foundry/animated-model-preview";
import { ModelLoadingStage } from "@/components/foundry/model-loading-stage";
import { CopyPreviewDetails } from "@/components/foundry/copy-preview-details";
import type { SkinPreviewStatus } from "@/components/skins/skin-preview.types";
import { SkinPreviewStatusRow } from "@/components/skins/skin-preview-status";
import { useSkinModelPreview } from "@/hooks/use-skin-model-preview";
import { getErrorMessage } from "@/lib/errors";
import { previewFailureLabel } from "@/lib/preview-failures";
import type { LocalMod } from "@/types/mods";

interface SkinPreviewPanelProps {
  hero: string;
  /** The skin to show, or null for the hero's default look. */
  mod: LocalMod | null;
  status: SkinPreviewStatus;
  /** Wears the skin on show. Offered while the status is notEquipped. */
  onWear: () => void;
  wearDisabled: boolean;
  onClose: () => void;
}

/**
 * The 3D turntable beside the skins: the chosen skin's hero model, decoded from
 * its VPK and rendered with the Foundry's viewer. It is a look, not an editor;
 * nothing here writes to the skin.
 */
export const SkinPreviewPanel = ({
  hero,
  mod,
  status,
  onWear,
  wearDisabled,
  onClose,
}: SkinPreviewPanelProps) => {
  const { t } = useTranslation();
  const preview = useSkinModelPreview(hero, mod);
  const label = mod?.name ?? t("skins.preview.defaultLabel", { hero });
  const title = mod?.name ?? t("skins.default");

  return (
    <aside
      aria-label={t("skins.preview.title")}
      className='skins-preview m-4 ml-0 flex shrink-0 flex-col overflow-hidden rounded-xl border bg-card'>
      <div className='flex min-h-[54px] flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b px-3.5 py-2.5'>
        <h3
          className='min-w-0 flex-1 basis-36 truncate font-semibold text-sm'
          title={title}>
          {title}
        </h3>
        <div className='flex items-center gap-1.5'>
          <SkinPreviewStatusRow
            onWear={onWear}
            status={status}
            wearDisabled={wearDisabled}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                aria-label={t("skins.preview.close")}
                className='size-7 text-muted-foreground hover:text-foreground'
                onClick={onClose}
                size='icon'
                variant='ghost'>
                <XIcon aria-hidden className='size-4' />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("skins.preview.close")}</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <div className='relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-gradient-to-b from-muted/40 to-background'>
        <PreviewSurface hero={hero} label={label} preview={preview} />
      </div>
    </aside>
  );
};

interface PanelNoticeProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

const PanelNotice = ({
  icon,
  title,
  description,
  action,
}: PanelNoticeProps) => (
  <Empty className='border-0'>
    <EmptyHeader>
      <EmptyMedia>{icon}</EmptyMedia>
      <EmptyTitle className='text-sm'>{title}</EmptyTitle>
      <EmptyDescription className='text-xs'>{description}</EmptyDescription>
    </EmptyHeader>
    {action && <EmptyContent>{action}</EmptyContent>}
  </Empty>
);

interface PreviewSurfaceProps {
  hero: string | null;
  preview: ReturnType<typeof useSkinModelPreview>;
  label: string;
}

export const PreviewSurface = ({
  hero,
  preview,
  label,
}: PreviewSurfaceProps) => {
  const { t } = useTranslation();

  // The empty stage stands in for the model so the panel never sits empty.
  if (preview.isPending) {
    return (
      <ModelLoadingStage hero={hero} status={t("skins.preview.loading")} />
    );
  }

  if (preview.isError || (preview.data && preview.data.kind !== "model")) {
    return (
      <PanelNotice
        action={
          preview.isError ? (
            <div className='space-y-3'>
              <Button
                icon={<ArrowClockwiseIcon className='h-4 w-4' />}
                onClick={() => void preview.refetch()}
                size='sm'
                variant='outline'>
                {t("skins.preview.retry")}
              </Button>
              <CopyPreviewDetails details={getErrorMessage(preview.error)} />
            </div>
          ) : undefined
        }
        description={t(
          preview.isError
            ? previewFailureLabel(preview.error)
            : preview.data?.kind === "missingAssets"
              ? "modPreview.failures.previewMissingAssets"
              : "modPreview.unsupportedHint",
        )}
        icon={
          <WarningIcon
            className='h-12 w-12 text-amber-500 opacity-70'
            weight='duotone'
          />
        }
        title={t(
          preview.isError
            ? "skins.preview.failed"
            : "skins.preview.unsupported",
        )}
      />
    );
  }

  if (!preview.data || preview.data.kind !== "model") return null;
  return (
    <AnimatedModelPreview
      key={`${preview.data.filePath}:${preview.data.entryPath}`}
      hero={hero ?? undefined}
      model={preview.data.model}
      label={label}
      source={preview.data}
      comparisonSource={
        preview.data.stockFilePath
          ? {
              filePath: preview.data.stockFilePath,
              entryPath: preview.data.entryPath,
            }
          : undefined
      }
      comparisonRevision={preview.data.revision}
      comparisonAvailable={!!preview.data.stockFilePath}
    />
  );
};
