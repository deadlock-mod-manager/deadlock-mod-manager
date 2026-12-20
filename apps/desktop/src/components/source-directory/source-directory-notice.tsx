import { Button } from "@deadlock-mods/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@deadlock-mods/ui/components/empty";
import { MagnifyingGlassIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { StackedPackagesIcon } from "@/components/shared/stacked-packages-icon";
import { useTranslation } from "react-i18next";

interface SourceDirectoryNoticeProps {
  isError: boolean;
  isRefetching: boolean;
  totalCount: number;
  entriesCount: number;
  showGameBanana: boolean;
  onRetry: () => void;
  onClearFilters: () => void;
  onAddByUrl: () => void;
}

export const SourceDirectoryNotice = ({
  isError,
  isRefetching,
  totalCount,
  entriesCount,
  showGameBanana,
  onRetry,
  onClearFilters,
  onAddByUrl,
}: SourceDirectoryNoticeProps) => {
  const { t } = useTranslation();

  if (isError) {
    return (
      <Empty className='py-16'>
        <EmptyHeader>
          <EmptyMedia variant='icon'>
            <WarningCircleIcon />
          </EmptyMedia>
          <EmptyTitle>{t("sourceDirectory.errorTitle")}</EmptyTitle>
          <EmptyDescription>
            {t("sourceDirectory.errorDescription")}
          </EmptyDescription>
          <div className='mt-4 flex gap-2'>
            <Button
              isLoading={isRefetching}
              onClick={onRetry}
              variant='outline'>
              {t("sourceDirectory.retry")}
            </Button>
            <Button onClick={onAddByUrl} variant='ghost'>
              {t("sourceDirectory.addByUrl")}
            </Button>
          </div>
        </EmptyHeader>
      </Empty>
    );
  }

  if (totalCount === 0) {
    return (
      <Empty className='py-16'>
        <EmptyHeader>
          <EmptyMedia variant='icon'>
            <StackedPackagesIcon />
          </EmptyMedia>
          <EmptyTitle>{t("sourceDirectory.emptyTitle")}</EmptyTitle>
          <EmptyDescription>
            {t("sourceDirectory.emptyDescription")}
          </EmptyDescription>
          <Button className='mt-4' onClick={onAddByUrl} variant='outline'>
            {t("sourceDirectory.addByUrl")}
          </Button>
        </EmptyHeader>
      </Empty>
    );
  }

  if (entriesCount === 0 && !showGameBanana) {
    return (
      <Empty className='py-16'>
        <EmptyHeader>
          <EmptyMedia variant='icon'>
            <MagnifyingGlassIcon />
          </EmptyMedia>
          <EmptyTitle>{t("sourceDirectory.noMatchesTitle")}</EmptyTitle>
          <EmptyDescription>
            {t("sourceDirectory.noMatchesDescription")}
          </EmptyDescription>
          <Button className='mt-4' onClick={onClearFilters} variant='outline'>
            {t("sourceDirectory.clearFilters")}
          </Button>
        </EmptyHeader>
      </Empty>
    );
  }

  return null;
};
