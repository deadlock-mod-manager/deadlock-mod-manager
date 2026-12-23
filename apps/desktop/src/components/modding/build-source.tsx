import { Button } from "@deadlock-mods/ui/components/button";
import { UploadSimpleIcon, BroadcastIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { InlineMessage } from "@/components/shared/inline-message";
import { useFileDrop } from "@/hooks/use-file-drop";
import { VPK_PATTERN } from "@/lib/file-patterns";
import { getSourceFilePath } from "@/lib/file-utils";
import logger from "@/lib/logger";
import { selectBuild } from "@/lib/modding";
import { useSkinBench } from "@/lib/squads/skin-bench";
import { cn } from "@/lib/utils";
import type { SkinBench } from "@/types/generated/SkinBench";
import { BuildFileMenu } from "./build-file-menu";
import { LiveTestControls } from "./live-test-controls";
import { WorkshopArt } from "./workshop-art";

export const BuildSource = ({
  path,
  active,
}: {
  path: string | null;
  active: SkinBench | null;
}) => {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [problem, setProblem] = useState<
    "single" | "original" | "pickFailed" | null
  >(null);
  const choose = (file: string) => {
    if (!VPK_PATTERN.test(file)) {
      setProblem("single");
      return;
    }
    setProblem(null);
    selectBuild(file);
    if (params.has("active")) {
      const next = new URLSearchParams(params);
      next.delete("active");
      setParams(next, { replace: true });
    }
  };
  const picker = useMutation({
    mutationFn: () =>
      open({
        multiple: false,
        filters: [{ name: "VPK", extensions: ["vpk"] }],
      }),
    onMutate: () => setProblem(null),
    onSuccess: (file) => {
      if (file) choose(file);
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).error("Failed to open the file picker");
      setProblem("pickFailed");
    },
  });
  const { dragHandlers, isDragging } = useFileDrop(
    (source) => {
      if (source.kind !== "vpk") {
        setProblem("single");
        return;
      }
      const original = getSourceFilePath(source.file);
      if (original) choose(original);
      else setProblem("original");
    },
    () => setProblem("single"),
    "original",
  );
  const lastCopiedAt = useSkinBench((s) => s.lastCopiedAt);
  const updated = lastCopiedAt === null ? null : new Date(lastCopiedAt);
  const art = path ? active?.hero : "McGinnis";
  return (
    <section
      {...dragHandlers}
      className={cn(
        "relative isolate overflow-hidden rounded-xl border bg-card",
        !path && "border-primary/30 border-dashed",
        isDragging &&
          "border-primary bg-primary/10 ring-2 ring-primary/40 ring-inset",
      )}>
      <WorkshopArt hero={art} />
      <div className='modding-illustrated relative flex min-h-48 min-w-0 flex-col items-start justify-center gap-3 px-5 py-4 lg:min-h-56 lg:gap-5 lg:px-8 lg:py-7'>
        {!path ? (
          <>
            <div>
              <h2 className='font-heading font-bold text-3xl leading-tight'>
                {t("modding.drop")}
              </h2>
              <p className='mt-2 max-w-[62ch] text-pretty text-muted-foreground leading-relaxed'>
                {t("modding.sourceHint")}
              </p>
            </div>
            <Button
              isLoading={picker.isPending}
              icon={<UploadSimpleIcon weight='bold' />}
              onClick={() => picker.mutate()}>
              {t("skinBench.choose")}
            </Button>
          </>
        ) : (
          <>
            <div className='w-full'>
              {active && (
                <div
                  className='mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] tabular-nums text-muted-foreground'
                  role='status'>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 font-medium",
                      active.error
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-green-700 dark:text-green-400",
                    )}>
                    <BroadcastIcon
                      aria-hidden
                      className='size-4'
                      weight='bold'
                    />
                    {t(active.error ? "modding.rejected" : "modding.follow")}
                  </span>
                  <span className='border-x px-3'>
                    {t("modding.revision", { revision: active.revision })}
                  </span>
                  {updated && (
                    <time
                      className='whitespace-nowrap'
                      dateTime={updated.toISOString()}
                      title={updated.toLocaleString()}>
                      {t("modding.updated", {
                        time: updated.toLocaleTimeString(),
                      })}
                    </time>
                  )}
                </div>
              )}
              <h2 className='max-w-full truncate font-heading font-bold text-2xl'>
                {active?.hero ?? t("modding.build")}
              </h2>
              <BuildFileMenu
                path={path}
                active={!!active}
                picking={picker.isPending}
                onChange={() => picker.mutate()}
              />
            </div>
            <LiveTestControls path={path} />
          </>
        )}
        {problem && <InlineMessage title={t(`modding.${problem}`)} />}
      </div>
    </section>
  );
};
