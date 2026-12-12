import { Button } from "@deadlock-mods/ui/components/button";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@deadlock-mods/ui/components/empty";
import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import { MagnifyingGlassIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useBuilderSites } from "@/hooks/use-forge-bridge";
import { BuilderCard } from "./builder-card";

interface BuilderDirectoryProps {
  search: string;
  onClear: () => void;
}

export const BuilderDirectory = ({
  search,
  onClear,
}: BuilderDirectoryProps) => {
  const { t } = useTranslation();
  const { data, isPending, isError, isRefetching, refetch } = useBuilderSites();
  if (isPending)
    return <Skeleton className='h-80 w-full max-w-sm rounded-xl' />;
  const query = search.trim().toLowerCase();
  const sites = data?.filter((site) =>
    [site.name, ...site.origins].some((value) =>
      value.toLowerCase().includes(query),
    ),
  );
  if (isError || !sites?.length) {
    return (
      <Empty className='py-16'>
        <EmptyHeader>
          <EmptyMedia variant='icon'>
            {isError ? <WarningCircleIcon /> : <MagnifyingGlassIcon />}
          </EmptyMedia>
          <EmptyTitle role='status'>
            {t(isError ? "builders.loadFailed" : "builders.noMatches")}
          </EmptyTitle>
          <Button
            className='mt-4'
            isLoading={isRefetching}
            variant='outline'
            onClick={isError ? () => void refetch() : onClear}>
            {t(isError ? "sourceDirectory.retry" : "builders.clearSearch")}
          </Button>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className='grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3'>
      {sites.map((site) => (
        <BuilderCard key={site.id} site={site} />
      ))}
    </div>
  );
};
