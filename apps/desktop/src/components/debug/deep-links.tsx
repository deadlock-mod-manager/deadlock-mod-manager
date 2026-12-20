import { Button } from "@deadlock-mods/ui/components/button";
import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import { RefreshCcw } from "@deadlock-mods/ui/icons";
import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

type DeepLinkDebugInfo = {
  debug_mode: boolean;
  target_os: string;
  registered_schemes: string[];
  registry_status: Record<string, string>;
};

export const DeepLinks = () => {
  const { t } = useTranslation();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["deep-link-debug"],
    queryFn: () => invoke<DeepLinkDebugInfo>("get_deep_link_debug_info"),
  });

  return (
    <section className='space-y-5 text-sm'>
      <header className='flex items-center justify-between gap-4'>
        <div className='space-y-1'>
          <h2 className='font-semibold text-base'>{t("debug.protocols")}</h2>
          <p className='text-muted-foreground'>{t("debug.protocolHint")}</p>
        </div>
        <Button
          size='sm'
          variant='outline'
          icon={<RefreshCcw />}
          disabled={isFetching}
          onClick={() => refetch()}>
          {t("developer.shards.refresh")}
        </Button>
      </header>
      {error ? (
        <p role='alert' className='text-destructive'>
          {getErrorMessage(error)}
        </p>
      ) : !data ? (
        <Skeleton className='h-28' />
      ) : (
        <>
          <dl className='divide-y border-y'>
            {data.registered_schemes.map((scheme) => {
              const status = data.registry_status[scheme];
              return (
                <div
                  key={scheme}
                  className='flex items-center justify-between gap-4 py-4'>
                  <dt className='font-mono select-text'>{scheme}://</dt>
                  <dd
                    className={cn(
                      "text-right",
                      data.target_os !== "windows"
                        ? "text-muted-foreground"
                        : status === "REGISTERED"
                          ? "text-green-700 dark:text-green-400"
                          : "text-destructive",
                    )}>
                    {data.target_os !== "windows"
                      ? t("debug.windowsOnly")
                      : status === "REGISTERED"
                        ? t("debug.registered")
                        : status === "NOT_FOUND"
                          ? t("debug.missing")
                          : status}
                  </dd>
                </div>
              );
            })}
          </dl>
          <p className='text-muted-foreground'>
            {t(data.debug_mode ? "debug.devBuild" : "debug.releaseBuild")} (
            <span className='capitalize'>{data.target_os}</span>)
          </p>
        </>
      )}
    </section>
  );
};
