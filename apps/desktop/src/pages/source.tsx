import { Button } from "@deadlock-mods/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@deadlock-mods/ui/components/empty";
import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import { WarningCircleIcon } from "@phosphor-icons/react";
import { StackedPackagesIcon } from "@/components/shared/stacked-packages-icon";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import { AddModSourceDialog } from "@/components/settings/add-mod-source-dialog";
import { SourcePageHeader } from "@/components/source-directory/source-page-header";
import { SourcePreviewCatalog } from "@/components/source-directory/source-preview-catalog";
import { useNativeSources } from "@/lib/mod-sources";
import { useSourceDirectory } from "@/hooks/use-source-directory";
import { useToolbarBackLink } from "@/hooks/use-toolbar-back-button";
import { findEnrolledSource } from "@/lib/source-directory/utils";

const SourcePage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  useToolbarBackLink("/sources", t("sourceDirectory.backToDirectory"));
  const id = useParams().id ?? "";
  const directory = useSourceDirectory();
  const enrolled = useNativeSources();
  const [adding, setAdding] = useState(false);
  const entry = directory.data?.find((item) => item.id === id);

  if (directory.isPending) {
    return (
      <div className='space-y-4 px-4 pt-4'>
        <Skeleton className='h-4 w-48' />
        <div className='flex gap-4'>
          <Skeleton className='size-14 rounded-md' />
          <div className='space-y-2'>
            <Skeleton className='h-7 w-64' />
            <Skeleton className='h-4 w-32' />
            <Skeleton className='h-4 w-96' />
          </div>
        </div>
      </div>
    );
  }

  if (!entry) {
    return (
      <Empty className='py-16'>
        <EmptyHeader>
          <EmptyMedia variant='icon'>
            {directory.isError ? (
              <WarningCircleIcon />
            ) : (
              <StackedPackagesIcon />
            )}
          </EmptyMedia>
          <EmptyTitle>
            {directory.isError
              ? t("sourceDirectory.errorTitle")
              : t("sourceDirectory.notListedTitle")}
          </EmptyTitle>
          <EmptyDescription>
            {directory.isError
              ? t("sourceDirectory.errorDescription")
              : t("sourceDirectory.notListedDescription")}
          </EmptyDescription>
          <div className='mt-4 flex gap-2'>
            {directory.isError && (
              <Button
                isLoading={directory.isRefetching}
                onClick={() => void directory.refetch()}
                variant='outline'>
                {t("sourceDirectory.retry")}
              </Button>
            )}
            <Button onClick={() => navigate("/sources")} variant='ghost'>
              {t("sourceDirectory.backToDirectory")}
            </Button>
          </div>
        </EmptyHeader>
      </Empty>
    );
  }

  const enrolledSource = findEnrolledSource(entry, enrolled.data);
  return (
    <div className='h-full min-h-0 w-full space-y-5 overflow-y-auto px-4 pt-4 pb-6'>
      <SourcePageHeader
        enrolled={enrolledSource}
        entry={entry}
        onAdd={() => setAdding(true)}
      />
      <SourcePreviewCatalog added={Boolean(enrolledSource)} entry={entry} />
      {adding && (
        <AddModSourceDialog
          expectedSourceId={entry.sourceId}
          initialUrl={entry.descriptorUrl}
          mismatchMessage={t("sourceDirectory.sourceMismatch")}
          onOpenChange={setAdding}
          open
        />
      )}
    </div>
  );
};

export default SourcePage;
