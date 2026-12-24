import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  AlertTriangle,
  Check,
  CheckCircle,
  Copy,
  RefreshCcw,
  Wrench,
  XCircle,
} from "@deadlock-mods/ui/icons";
import { useQuery, useMutation } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import { InlineMessage } from "@/components/shared/inline-message";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { getErrorMessage } from "@/lib/errors";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { invokeGuarded, isGameRunningError } from "@/lib/game-guard";
import logger from "@/lib/logger";

type ShardInfo = {
  index: number;
  directory: string;
  exists: boolean;
  enabledVpks: number;
  manifestMods: number;
  outOfRangeVpks: boolean;
  inGameinfo: boolean;
};

type ShardDiagnostics = {
  profileFolder: string | null;
  shardCapacity: number;
  maxShards: number;
  shardingActive: boolean;
  shardsInUse: number;
  totalEnabledVpks: number;
  manifestVersion: number;
  manifestMods: number;
  manifestEnabledMods: number;
  expectedSearchPaths: string[];
  gameinfoSearchPaths: string[];
  searchPathsInSync: boolean;
  needsMigration: boolean;
  shards: ShardInfo[];
  issues: string[];
};

const ShardDiagnostics = () => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const profile = usePersistedStore((state) => state.getActiveProfile());
  const profileFolder = profile?.folderName ?? null;
  const name = profile?.name ?? t("developer.shards.defaultProfile");
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ["shard-diagnostics", profileFolder],
    staleTime: 0,
    queryFn: () =>
      invoke<ShardDiagnostics>("get_shard_diagnostics", { profileFolder }),
  });
  const resync = useMutation({
    mutationFn: async () => {
      const confirmed = await confirm({
        title: t("debug.resyncTitle", { name }),
        body: t("debug.resyncBody"),
        actionButton: t("developer.shards.resync"),
        actionButtonVariant: "default",
        cancelButton: t("common.cancel"),
      });
      if (
        !confirmed ||
        usePersistedStore.getState().getActiveProfile()?.id !== profile?.id
      )
        return;
      await invokeGuarded("resync_profile_shards", { profileFolder });
      return true;
    },
    onSuccess: (done) => {
      if (done) toast.success(t("developer.shards.resyncSuccess"));
    },
    onSettled: async (done, failure) => {
      if (done || failure) await refetch();
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (reason) => {
      if (isGameRunningError(reason)) return;
      logger.withError(reason).error("Failed to resync profile shards");
      toast.error(t("developer.shards.resyncFailed"), {
        description: getErrorMessage(reason),
      });
    },
  });
  const { copy, copied, failed: copyFailed } = useCopyToClipboard();

  const refresh = (
    <Button
      disabled={isFetching || resync.isPending}
      onClick={() => refetch()}
      size='sm'
      variant='outline'
      icon={<RefreshCcw />}>
      {t("developer.shards.refresh")}
    </Button>
  );
  if (error || !data) {
    if (isFetching) return <Skeleton className='h-32 w-full' />;
    return (
      <div className='flex items-center justify-between gap-4'>
        <p role='alert' className='text-sm text-destructive'>
          {error ? getErrorMessage(error) : t("developer.shards.unavailable")}
        </p>
        {refresh}
      </div>
    );
  }
  const shards = data.shards.filter(
    (shard) => shard.exists || shard.enabledVpks > 0 || shard.manifestMods > 0,
  );
  const hasIssues = data.issues.length > 0;
  const stats = [
    {
      label: t("developer.shards.statEnabledVpks"),
      value: data.totalEnabledVpks,
    },
    {
      label: t("developer.shards.statShardsInUse"),
      value: `${data.shardsInUse} / ${data.maxShards}`,
    },
    {
      label: t("developer.shards.statGameinfo"),
      value: t(
        data.searchPathsInSync
          ? "developer.shards.inSync"
          : "developer.shards.outOfSync",
      ),
    },
    {
      label: t("developer.shards.statMigration"),
      value: t(
        data.needsMigration
          ? "developer.shards.pending"
          : "developer.shards.notNeeded",
      ),
    },
  ];
  return (
    <div className='space-y-7 text-sm'>
      <section className='space-y-4 rounded-lg border bg-card p-5'>
        <header className='flex flex-wrap items-center justify-between gap-4'>
          <div className='flex min-w-0 items-center gap-3'>
            {hasIssues ? (
              <AlertTriangle className='size-6 shrink-0 text-amber-600 dark:text-amber-400' />
            ) : (
              <CheckCircle className='size-6 shrink-0 text-green-700 dark:text-green-400' />
            )}
            <div className='min-w-0 space-y-0.5'>
              <h2 className='font-semibold text-base' aria-live='polite'>
                {hasIssues
                  ? t("developer.shards.issuesFound", {
                      count: data.issues.length,
                    })
                  : t("debug.healthy")}
              </h2>
              <p className='truncate text-[13px] text-muted-foreground'>
                {t("debug.profile", {
                  name,
                  enabled: data.manifestEnabledMods,
                  total: data.manifestMods,
                })}
              </p>
            </div>
          </div>
          <div className='flex flex-wrap items-center gap-2'>
            <Button
              onClick={() => copy(JSON.stringify(data, null, 2))}
              variant='ghost'
              size='sm'
              icon={copied ? <Check /> : <Copy />}>
              {t(copied ? "common.copied" : "developer.shards.copyJson")}
            </Button>
            {refresh}
            <Button
              disabled={isFetching || resync.isPending}
              onClick={() => resync.mutate()}
              size='sm'
              variant={hasIssues ? "default" : "outline"}
              icon={<Wrench />}>
              {t("developer.shards.resync")}
            </Button>
          </div>
        </header>
        {copyFailed && (
          <InlineMessage title={t("developer.shards.copyFailed")} />
        )}
        {hasIssues && (
          <ul className='list-disc space-y-1 pl-5 text-amber-800 dark:text-amber-200 select-text'>
            {data.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}
        <dl className='grid grid-cols-2 gap-4 border-t pt-4 sm:grid-cols-4'>
          {stats.map(({ label, value }) => (
            <div key={label} className='space-y-1'>
              <dt className='text-muted-foreground text-xs'>{label}</dt>
              <dd className='font-medium tabular-nums'>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section>
        <h2 className='font-semibold text-base'>{t("debug.capacity")}</h2>
        <p className='mt-1 mb-3 text-muted-foreground text-[13px]'>
          {t("debug.capacityHint", { count: data.shardCapacity })}
        </p>
        {shards.length === 0 ? (
          <p>{t("debug.noFolders")}</p>
        ) : (
          <div className='overflow-x-auto'>
            <table className='w-full text-left tabular-nums'>
              <thead className='border-b text-xs text-muted-foreground'>
                <tr>
                  <th className='py-2 pr-4 font-medium'>
                    {t("developer.shards.colShard")}
                  </th>
                  <th className='pr-4 font-medium'>
                    {t("developer.shards.colDirectory")}
                  </th>
                  <th className='pr-4 font-medium'>
                    {t("developer.shards.colEnabled")}
                  </th>
                  <th className='pr-4 font-medium'>
                    {t("developer.shards.colManifest")}
                  </th>
                  <th className='font-medium'>
                    {t("developer.shards.colGameinfo")}
                  </th>
                </tr>
              </thead>
              <tbody className='divide-y'>
                {shards.map((shard) => (
                  <tr key={shard.index}>
                    <td className='py-4 pr-4'>{shard.index}</td>
                    <td className='max-w-80 min-w-32 break-all py-3 pr-6 font-mono text-xs select-text'>
                      {shard.directory}
                    </td>
                    <td className='min-w-36 pr-6'>
                      <div className='flex items-center gap-3'>
                        <span className='whitespace-nowrap'>
                          {shard.enabledVpks} / {data.shardCapacity}
                        </span>
                        <div className='h-1.5 w-20 overflow-hidden rounded-full bg-muted'>
                          <div
                            className='h-full rounded-full bg-primary'
                            style={{
                              width: `${(100 * shard.enabledVpks) / data.shardCapacity}%`,
                            }}
                          />
                        </div>
                      </div>
                      {shard.outOfRangeVpks && (
                        <Badge variant='destructive'>
                          {t("developer.shards.outOfRange")}
                        </Badge>
                      )}
                    </td>
                    <td className='pr-4'>{shard.manifestMods}</td>
                    <td
                      className={cn(
                        !shard.inGameinfo &&
                          (shard.enabledVpks
                            ? "text-destructive"
                            : "text-muted-foreground"),
                      )}>
                      {t(
                        shard.inGameinfo
                          ? "debug.listed"
                          : shard.enabledVpks
                            ? "debug.missing"
                            : "debug.unused",
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <details className='border-t pt-4' open={!data.searchPathsInSync}>
        <summary className='cursor-pointer font-semibold'>
          {t("developer.shards.searchPathsTitle")}
        </summary>
        <p className='mt-3 text-muted-foreground text-[13px] select-text'>
          {t("developer.shards.profileLine", {
            profile: data.profileFolder ?? t("developer.shards.defaultProfile"),
            version: data.manifestVersion,
            mods: data.manifestMods,
            enabled: data.manifestEnabledMods,
          })}
        </p>
        <div className='mt-4 grid gap-4 break-all select-text sm:grid-cols-2'>
          <div>
            <p className='mb-2 font-medium text-sm'>
              {t("developer.shards.expected")}
            </p>
            <ul className='space-y-1 font-mono text-xs'>
              {data.expectedSearchPaths.map((path) => (
                <li className='flex items-center gap-2' key={path}>
                  {data.gameinfoSearchPaths.includes(path) ? (
                    <CheckCircle className='h-3.5 w-3.5 shrink-0 text-green-600 dark:text-green-500' />
                  ) : (
                    <XCircle className='h-3.5 w-3.5 shrink-0 text-destructive' />
                  )}
                  {path}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className='mb-2 font-medium text-sm'>
              {t("developer.shards.inGameinfoFile")}
            </p>
            {data.gameinfoSearchPaths.length === 0 ? (
              <p className='text-muted-foreground text-xs'>
                {t("developer.shards.noGameinfoPaths")}
              </p>
            ) : (
              <ul className='space-y-1 font-mono text-xs text-muted-foreground'>
                {data.gameinfoSearchPaths.map((path) => (
                  <li key={path}>{path}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </details>
    </div>
  );
};

export default ShardDiagnostics;
