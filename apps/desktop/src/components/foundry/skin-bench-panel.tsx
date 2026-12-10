import { Button } from "@deadlock-mods/ui/components/button";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  FlaskIcon,
  LightningIcon,
  StopIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { SquadConfirmDialog } from "@/components/squads/squad-confirm-dialog";
import { useExperimentalFeature } from "@/hooks/use-experimental-feature";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { nextMatchSkinsOn } from "@/lib/squads/active-sync-server";
import { requestReception } from "@/lib/squads/reception";
import {
  benchFileName,
  loadSkinBench,
  startSkinBench,
  stopSkinBench,
  useSkinBench,
} from "@/lib/squads/skin-bench";
import { usePersistedStore } from "@/lib/store";

/** One line of the bench's card; a warning is red with an icon. */
const BenchLine = ({
  warn,
  children,
}: {
  warn?: boolean;
  children: ReactNode;
}) =>
  warn ? (
    <p className='flex gap-1.5 text-destructive text-xs leading-[1.4]'>
      <WarningIcon className='mt-px h-[13px] w-[13px] shrink-0' />
      {children}
    </p>
  ) : (
    <p className='text-muted-foreground text-xs leading-[1.4]'>{children}</p>
  );

/**
 * The skin test bench: follows the VPK a mod author builds and puts each
 * build into the next map the running game loads, through the next-match skins.
 * With `path`, it offers that file instead of asking for one.
 */
export const SkinBenchPanel = ({ path }: { path?: string }) => {
  const { t } = useTranslation();
  const squadsEnabled = useExperimentalFeature("squads");
  const nextMatchOn = usePersistedStore(nextMatchSkinsOn);
  const bench = useSkinBench((state) => state.bench);
  const sandbox = useSkinBench((state) => state.sandbox);
  const setHotSwapEnabled = usePersistedStore(
    (state) => state.setHotSwapEnabled,
  );
  const [confirmingHotSwap, setConfirmingHotSwap] = useState(false);

  // Squads' runtime, which also loads it, does not run while Squads is off.
  useEffect(() => {
    void loadSkinBench();
  }, []);
  const sandboxLine =
    sandbox &&
    (sandbox.kind === "refused"
      ? {
          warn: true,
          text: t(`squadStatus.events.hotSwapRefused.${sandbox.reason}`),
        }
      : {
          warn: sandbox.kind === "failed",
          text: t(`skinBench.sandbox.${sandbox.kind}`),
        });

  const start = useMutation({
    mutationFn: async () => {
      const chosen =
        path ??
        (await openDialog({
          multiple: false,
          directory: false,
          filters: [{ name: "VPK", extensions: ["vpk"] }],
        }));
      return chosen === null ? null : startSkinBench(chosen);
    },
    onSuccess: (started) => {
      if (!started) return;
      useSkinBench.setState({ bench: started, sandbox: null });
      void requestReception("change");
    },
    onError: (error) => {
      logger.withError(error).warn("Could not start the skin test bench");
      toast.error(t("skinBench.startFailed"), {
        description: getErrorMessage(error),
      });
    },
  });

  const stop = useMutation({
    mutationFn: stopSkinBench,
    onSuccess: () => {
      useSkinBench.setState({ bench: null, sandbox: null });
      // The cycle rewrites the maps without the bench's build.
      void requestReception("change");
    },
    onError: (error) => {
      logger.withError(error).warn("Could not stop the skin test bench");
      toast.error(t("skinBench.stopFailed"), {
        description: getErrorMessage(error),
      });
    },
  });

  const following =
    bench !== null && (path === undefined || bench.source === path);
  // A followed bench keeps its Stop button, so Squads turned off cannot strand it.
  if (!squadsEnabled && !following) return null;

  // The option lives in Squad settings, which need a server; an author may have none.
  const nextMatchOff = squadsEnabled && !nextMatchOn && (
    <>
      <BenchLine warn>{t("skinBench.needsNextMatch")}</BenchLine>
      <Button
        icon={<LightningIcon />}
        onClick={() => setConfirmingHotSwap(true)}
        size='sm'
        variant='outline'>
        {t("skinBench.turnOnNextMatch")}
      </Button>
    </>
  );

  return (
    <section className='flex flex-col gap-3'>
      <p className='font-semibold text-[10px] text-muted-foreground uppercase tracking-[0.08em]'>
        {t("skinBench.title")}
      </p>
      <div className='flex flex-col gap-2.5 rounded-lg border bg-card p-3.5'>
        {bench && following ? (
          <>
            <p
              className='truncate font-semibold text-[13px]'
              title={bench.source}>
              {benchFileName(bench)}
            </p>
            {bench.hero ? (
              <BenchLine>
                {t("skinBench.following", {
                  hero: bench.hero,
                  revision: bench.revision,
                })}
              </BenchLine>
            ) : (
              <BenchLine warn>{t("skinBench.noHero")}</BenchLine>
            )}
            {bench.error && (
              <BenchLine warn>
                {t("skinBench.copyFailed", { error: bench.error })}
              </BenchLine>
            )}
            {!squadsEnabled && (
              <BenchLine warn>{t("skinBench.needsSquads")}</BenchLine>
            )}
            {nextMatchOff}
            {nextMatchOn && bench.hero && sandboxLine && (
              <BenchLine warn={sandboxLine.warn}>{sandboxLine.text}</BenchLine>
            )}
            <Button
              disabled={stop.isPending}
              icon={<StopIcon />}
              onClick={() => stop.mutate()}
              size='sm'
              variant='outline'>
              {t("skinBench.stop")}
            </Button>
          </>
        ) : (
          <>
            <BenchLine>
              {t(
                path ? "skinBench.exportDescription" : "skinBench.description",
              )}
            </BenchLine>
            {bench && (
              <BenchLine>
                {t("skinBench.replaces", {
                  file: benchFileName(bench),
                })}
              </BenchLine>
            )}
            {nextMatchOff}
            <Button
              disabled={!nextMatchOn || start.isPending}
              icon={<FlaskIcon />}
              onClick={() => start.mutate()}
              size='sm'
              variant='outline'>
              {t(path ? "skinBench.testExport" : "skinBench.choose")}
            </Button>
          </>
        )}
      </div>
      <SquadConfirmDialog
        actionLabel={t("squads.advanced.hotSwapConfirmAction")}
        description={t("squads.advanced.hotSwapConfirmDescription")}
        icon={<LightningIcon />}
        onConfirm={() => setHotSwapEnabled(true)}
        onOpenChange={setConfirmingHotSwap}
        open={confirmingHotSwap}
        title={t("squads.advanced.hotSwapConfirmTitle")}
      />
    </section>
  );
};
