import { Button } from "@deadlock-mods/ui/components/button";
import {
  FlaskIcon,
  LightningIcon,
  StopIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { requestReception } from "@/lib/squads/reception";
import {
  benchFileName,
  recordBuild,
  startSkinBench,
  stopSkinBench,
  useSkinBench,
} from "@/lib/squads/skin-bench";
import { usePersistedStore } from "@/lib/store";
import { NextMatchConfirmation } from "@/components/wardrobe/next-match-confirmation";

export const LiveTestControls = ({ path }: { path: string }) => {
  const { t } = useTranslation();
  const nextMatchOn = usePersistedStore(nextMatchSkinsOn);
  const bench = useSkinBench((state) => state.bench);
  const sandbox = useSkinBench((state) => state.sandbox);
  const [confirmingHotSwap, setConfirmingHotSwap] = useState(false);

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
    mutationFn: startSkinBench,
    onMutate: () => stop.reset(),
    onSuccess: (started) => {
      recordBuild(started);
      void requestReception("change");
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Could not start the skin test bench");
    },
  });

  const stop = useMutation({
    mutationFn: stopSkinBench,
    onSuccess: () => {
      void requestReception("change");
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Could not stop the skin test bench");
    },
  });

  const following = bench?.source === path;
  const warning =
    following && bench.error
      ? t("modding.failed")
      : following && !bench.hero
        ? t("skinBench.noHero")
        : null;
  return (
    <div className='w-full space-y-3'>
      {!following && bench && (
        <p className='text-[13px] break-all'>
          {t("skinBench.replaces", { file: benchFileName(bench) })}
        </p>
      )}
      {!nextMatchOn && (
        <p className='text-[13px]'>{t("skinBench.needsNextMatch")}</p>
      )}
      <div className='flex flex-wrap items-center gap-2'>
        {following ? (
          <Button
            isLoading={stop.isPending}
            disabled={stop.isPending}
            icon={<StopIcon weight='fill' />}
            onClick={() => stop.mutate()}
            variant='outline'>
            {t("skinBench.stop")}
          </Button>
        ) : (
          nextMatchOn && (
            <Button
              isLoading={start.isPending}
              disabled={start.isPending}
              icon={<FlaskIcon />}
              onClick={() => start.mutate(path)}>
              {t("modding.start")}
            </Button>
          )
        )}
        {!nextMatchOn && (
          <Button
            icon={<LightningIcon />}
            onClick={() => setConfirmingHotSwap(true)}>
            {t("skinBench.turnOnNextMatch")}
          </Button>
        )}
      </div>
      {!following && start.error && start.variables === path && (
        <InlineMessage
          description={getErrorMessage(start.error)}
          title={t("skinBench.startFailed")}
        />
      )}
      {following && stop.error && (
        <InlineMessage
          description={getErrorMessage(stop.error)}
          title={t("skinBench.stopFailed")}
        />
      )}
      {warning && (
        <div
          role='alert'
          className='flex gap-2 rounded-md bg-amber-500/10 p-3 text-[13px] leading-relaxed'>
          <WarningIcon
            aria-hidden
            weight='duotone'
            className='mt-0.5 size-4 shrink-0 text-amber-500'
          />
          <div className='min-w-0'>
            <p>{warning}</p>
            {bench?.error && (
              <details className='mt-1 text-xs'>
                <summary className='cursor-pointer text-muted-foreground hover:text-foreground'>
                  {t("modding.details")}
                </summary>
                <p className='mt-2 break-all'>{bench.error}</p>
              </details>
            )}
          </div>
        </div>
      )}
      {following && nextMatchOn && bench.hero && !warning && (
        <p className='flex gap-2 text-[13px] text-muted-foreground'>
          {sandboxLine?.warn && (
            <WarningIcon
              aria-hidden
              className='mt-0.5 size-4 shrink-0 text-amber-500'
            />
          )}
          {sandboxLine?.text ?? t("modding.firstLoad")}
        </p>
      )}
      <NextMatchConfirmation
        onOpenChange={setConfirmingHotSwap}
        open={confirmingHotSwap}
      />
    </div>
  );
};
