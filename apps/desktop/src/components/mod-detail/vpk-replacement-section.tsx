import { useShownRef } from "@/hooks/use-shown-ref";
import {
  FolderOpenIcon,
  WarningIcon,
  ArrowsLeftRightIcon,
} from "@phosphor-icons/react";
import { Button } from "@deadlock-mods/ui/components/button";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQuery } from "@tanstack/react-query";
import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "@/lib/errors";
import { invokeGuarded } from "@/lib/game-guard";
import logger from "@/lib/logger";
import { validBuild } from "@/lib/modding";
import { REFETCH_INTERVAL_GAME_RUNNING } from "@/lib/query-constants";
import { useSkinBench } from "@/lib/squads/skin-bench";
import { usePersistedStore } from "@/lib/store";
import { isGameRunning } from "@/lib/tauri-commands";
import { InlineMessage } from "@/components/shared/inline-message";
import { VpkList } from "@/components/modding/vpk-list";
import { ModStatus, type LocalMod } from "@/types/mods";

export const VpkReplacementSection = ({ mod }: { mod: LocalMod }) => {
  const [paths, setPaths] = useState<string[]>([]);
  const bench = useSkinBench((s) => s.bench);
  const { t } = useTranslation();
  const profile = usePersistedStore((s) => s.getActiveProfile());
  const [review, setReview] = useState<string | null>(null);
  const picker = useMutation({
    mutationFn: () =>
      open({ multiple: true, filters: [{ name: "VPK", extensions: ["vpk"] }] }),
    onSuccess: (files) => {
      if (!files || !validBuild(files)) return;
      replace.reset();
      setReview(null);
      setPaths(files);
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).error("Failed to open the file picker");
    },
  });
  const { data: running } = useQuery({
    queryKey: ["is-game-running"],
    queryFn: isGameRunning,
    refetchInterval: REFETCH_INTERVAL_GAME_RUNNING,
  });
  const installed = mod.installedVpks ?? [];
  const eligible =
    profile && mod.status === ModStatus.Installed && installed.length > 0;
  const matches = paths.length === installed.length && paths.length > 0;
  const watching = bench && paths.includes(bench.source) ? bench : null;
  const revision = JSON.stringify([paths, watching?.revision, watching?.error]);
  const reviewing = review === revision && !watching?.error;
  const shownRef = useShownRef();
  const replace = useMutation({
    mutationFn: async () => {
      if (!eligible || !matches || !reviewing || running !== false) return;
      await invokeGuarded(
        "replace_mod_vpks",
        {
          modId: mod.remoteId || mod.id,
          sourceVpkPaths: paths,
          installedVpks: installed,
          profileFolder: profile.folderName,
        },
        { refuseIfGameRunning: true },
      );
      return true;
    },
    onSuccess: (done) => {
      if (done) {
        setReview(null);
        setPaths([]);
        toast.success(t("modDetail.vpkReplacement.success"));
      }
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).error("Failed to replace a mod's VPKs");
      if (!shownRef.current) {
        toast.error(t("modDetail.vpkReplacement.error"), {
          description: getErrorMessage(error),
        });
      }
    },
  });
  if (!eligible) return <p role='status'>{t("modding.install")}</p>;
  const busy = picker.isPending || replace.isPending;

  return (
    <section className='space-y-4 border-t pt-5'>
      <div className='space-y-1'>
        <h2 className='font-semibold text-base'>
          {t(reviewing ? "modding.review" : "modding.chooseNew")}
        </h2>
        <p className='text-muted-foreground text-[13px]'>
          {t("modding.scope", {
            name: mod.name,
            profile: profile.name,
            count: installed.length,
          })}
        </p>
      </div>
      {paths.length > 0 && (
        <div className='modding-review grid gap-5 rounded-lg border bg-card p-5'>
          <VpkList label={t("modding.current")} files={installed} />
          <VpkList label={t("modding.incoming")} files={paths} />
          {reviewing && (
            <p className='col-span-full flex items-start gap-2 border-t pt-4 text-[13px]'>
              <WarningIcon
                weight='duotone'
                className='mt-0.5 size-4 shrink-0 text-amber-500'
                aria-hidden
              />
              {t("modding.permanent")}
            </p>
          )}
        </div>
      )}
      {paths.length > 0 && !matches && (
        <p role='alert'>
          {t("modDetail.vpkReplacement.countMismatch", {
            expected: installed.length,
            actual: paths.length,
          })}
        </p>
      )}
      {watching?.error && <p role='alert'>{t("modding.failed")}</p>}
      {picker.isError && <InlineMessage title={t("modding.pickFailed")} />}
      {picker.data && !validBuild(picker.data) && (
        <InlineMessage title={t("modding.invalid")} />
      )}
      {replace.error && (
        <InlineMessage
          description={getErrorMessage(replace.error)}
          title={t("modDetail.vpkReplacement.error")}
        />
      )}
      {running && <p role='status'>{t("modding.close")}</p>}
      <div className='flex flex-wrap gap-2'>
        {reviewing ? (
          <>
            <Button
              variant='outline'
              disabled={replace.isPending}
              onClick={() => setReview(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant='destructive'
              isLoading={replace.isPending}
              disabled={replace.isPending || running !== false}
              onClick={() => replace.mutate()}>
              {t("modding.replace")}
            </Button>
          </>
        ) : (
          <>
            {matches && !watching?.error && (
              <Button
                icon={<ArrowsLeftRightIcon />}
                disabled={busy}
                onClick={() => setReview(revision)}>
                {t("modding.review")}
              </Button>
            )}
            <Button
              icon={<FolderOpenIcon />}
              variant={paths.length ? "outline" : "default"}
              disabled={busy}
              onClick={() => picker.mutate()}>
              {t(paths.length ? "modding.change" : "modding.choose")}
            </Button>
          </>
        )}
      </div>
    </section>
  );
};
