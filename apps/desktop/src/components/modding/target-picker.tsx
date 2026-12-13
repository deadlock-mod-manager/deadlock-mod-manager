import { Button } from "@deadlock-mods/ui/components/button";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { SearchInput } from "@deadlock-mods/ui/components/search-input";
import {
  CaretRightIcon,
  FolderOpenIcon,
  ArrowsLeftRightIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ModStatus, type LocalMod } from "@/types/mods";
import { ModIdentity } from "./mod-identity";

export const TargetPicker = ({
  mods,
  target,
  onSelect,
}: {
  mods: LocalMod[];
  target?: LocalMod;
  onSelect: (mod?: LocalMod) => void;
}) => {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const results = mods.filter((mod) =>
    [mod.name, mod.heroOverride || mod.detectedHero].some((value) =>
      value?.toLowerCase().includes(query),
    ),
  );
  if (target)
    return (
      <section className='space-y-3'>
        <h2 className='font-semibold text-base'>{t("modding.target")}</h2>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <ModIdentity mod={target} />
          <div className='flex flex-wrap gap-2'>
            <Button
              variant='ghost'
              size='sm'
              icon={<FolderOpenIcon />}
              onClick={() =>
                void invoke("show_mod_in_store", {
                  modId: target.remoteId || target.id,
                }).catch(() => toast.error(t("modding.folderFailed")))
              }>
              {t("modding.modFolder")}
            </Button>
            <Button
              variant='outline'
              size='sm'
              icon={<ArrowsLeftRightIcon />}
              onClick={() => onSelect()}>
              {t("modding.changeMod")}
            </Button>
          </div>
        </div>
      </section>
    );
  return (
    <section className='min-w-0'>
      <header className='sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 bg-background pb-4'>
        <div className='min-w-0 flex-1 basis-80 space-y-1'>
          <h2 className='flex items-baseline gap-2 font-["Forevs_Demo"] font-bold text-xl'>
            {t("modding.library")}
            <span className='font-sans font-medium text-muted-foreground text-sm tabular-nums'>
              {results.length}
            </span>
          </h2>
        </div>
        <div className='min-w-0 grow basis-60 sm:max-w-[19rem]'>
          <SearchInput
            className='bg-card'
            aria-label={t("modding.search")}
            placeholder={t("modding.search")}
            value={search}
            onClear={() => setSearch("")}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </header>
      {results.length ? (
        <div className='divide-y divide-border/60 border-y'>
          {results.map((mod) => {
            const hero = mod.heroOverride || mod.detectedHero;
            const count = mod.installedVpks?.length ?? 0;
            const enabled = mod.status === ModStatus.Installed && count > 0;
            return (
              <button
                disabled={!enabled}
                title={enabled ? undefined : t("modding.install")}
                type='button'
                className='modding-library-row group grid w-full scroll-mt-32 items-center gap-4 px-2 py-2.5 text-left enabled:hover:bg-accent/60 disabled:text-muted-foreground focus-visible:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring'
                key={mod.remoteId || mod.id}
                onClick={() => onSelect(mod)}>
                <ModIdentity mod={mod} />
                <span className='modding-library-detail truncate text-muted-foreground text-[13px]'>
                  {hero ||
                    (mod.isMap
                      ? t("modding.map")
                      : mod.isAudio || mod.detectedContent === "sound"
                        ? t("modding.audio")
                        : null)}
                </span>
                <span className='text-muted-foreground text-xs tabular-nums'>
                  {enabled
                    ? t("modding.vpkCount", { count })
                    : t("modding.inactive")}
                </span>
                {enabled && (
                  <CaretRightIcon
                    className='size-4 text-muted-foreground group-hover:text-primary'
                    aria-hidden
                  />
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className='flex flex-col items-center gap-3 border-t py-10 text-muted-foreground'>
          <MagnifyingGlassIcon className='size-6' aria-hidden />
          <p>{t(query ? "modding.empty" : "modding.emptyLibrary")}</p>
          {query && (
            <Button variant='outline' size='sm' onClick={() => setSearch("")}>
              {t("modding.clear")}
            </Button>
          )}
        </div>
      )}
    </section>
  );
};
