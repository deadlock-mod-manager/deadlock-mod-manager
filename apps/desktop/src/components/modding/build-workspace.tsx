import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { useBuild } from "@/lib/modding";
import { useRestoreSkinBench } from "@/lib/squads/use-skin-bench-events";
import { useSkinBench } from "@/lib/squads/skin-bench";
import { cn } from "@/lib/utils";
import { BuildSource } from "./build-source";
import { BuildOverview } from "./build-overview";
import { BuildHistory } from "./build-history";

export const BuildWorkspace = () => {
  const { t } = useTranslation();
  useRestoreSkinBench();
  const [params, setParams] = useSearchParams();
  const bench = useSkinBench((s) => s.bench);
  const selected = useBuild((s) => s.path);
  const path =
    bench && (params.has("active") || !selected) ? bench.source : selected;
  const active = bench?.source === path ? bench : null;
  return (
    <div className='h-full overflow-y-auto [container:modding/inline-size]'>
      <div className='mx-auto flex max-w-screen-2xl flex-col gap-5 px-4 pb-4 lg:gap-7 lg:pb-7 text-sm'>
        {bench && !active && (
          <Button
            className='self-start'
            variant='outline'
            onClick={() => setParams({ active: "1" })}>
            {t("modding.manage")}
          </Button>
        )}
        <BuildSource path={path} active={active} />
        <div className={cn("grid gap-7", active && "modding-live")}>
          <BuildOverview live={!!active} />
          {active && <BuildHistory />}
        </div>
      </div>
    </div>
  );
};
