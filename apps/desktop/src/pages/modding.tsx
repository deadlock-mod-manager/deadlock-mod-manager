import {
  ArrowsLeftRightIcon,
  FlaskIcon,
  HammerIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { BuildWorkspace } from "@/components/modding/build-workspace";
import { ModUpdate } from "@/components/modding/mod-update";
import PageTitle from "@/components/shared/page-title";
import { useFeatureEnabled } from "@/hooks/use-feature-enabled";
import { nextMatchSkinsSupported } from "@/lib/next-match-skins";
import { cn } from "@/lib/utils";
import Foundry from "./foundry";

const testView = {
  path: "/modding",
  label: "modding.test",
  subtitle: "modding.hint",
  icon: FlaskIcon,
  Page: BuildWorkspace,
};
const updateView = {
  path: "/modding?update=1",
  label: "modding.updateTab",
  subtitle: "modding.updateHint",
  icon: ArrowsLeftRightIcon,
  Page: ModUpdate,
};
const foundryView = {
  path: "/foundry",
  label: "navigation.foundry",
  subtitle: "foundry.picker.subtitle",
  icon: HammerIcon,
  Page: Foundry,
};

const Modding = ({ foundry = false }: { foundry?: boolean }) => {
  const { t } = useTranslation();
  const enabled = useFeatureEnabled("foundry");
  const [params] = useSearchParams();
  const supported = nextMatchSkinsSupported();
  const update = !supported || params.has("mod") || params.has("update");
  const {
    path: current,
    subtitle,
    Page,
  } = foundry ? foundryView : update ? updateView : testView;
  const available = [updateView];
  if (supported) available.unshift(testView);
  if (enabled) available.push(foundryView);

  return (
    <div className='flex h-full min-h-0 flex-col'>
      <header className='flex shrink-0 flex-wrap items-center justify-between gap-3 px-7 py-4'>
        <PageTitle
          className='min-w-0 flex-1 basis-72 gap-1 pt-0 text-[13px]'
          title={t("modding.title")}
          subtitle={t(subtitle)}
        />
        {available.length > 1 && (
          <nav
            aria-label={t("modding.title")}
            className='flex gap-0.5 rounded-lg border bg-card p-[3px]'>
            {available.map(({ path, label, icon: Icon }) => (
              <Link
                key={path}
                to={path}
                aria-current={path === current ? "page" : undefined}
                className={cn(
                  "inline-flex items-center gap-2 rounded-md px-3 py-1.5 font-medium text-[13px] transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  path === current
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}>
                <Icon aria-hidden className='size-4' />
                {t(label)}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <div className='min-h-0 flex-1'>
        <Page />
      </div>
    </div>
  );
};
export default Modding;
