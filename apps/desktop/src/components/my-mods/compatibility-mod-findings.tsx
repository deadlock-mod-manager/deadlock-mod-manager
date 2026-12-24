import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import type { HudCheck } from "@/types/generated/HudCheck";
import type { AssetWarning } from "./asset-compatibility-report";
import { CompatibilityWarnings } from "./compatibility-findings";
import { CompatibilityModRow } from "./compatibility-mod-row";
import { CopyCompatibilityFindings } from "./copy-compatibility-findings";
import type { DataWarning } from "./data-compatibility-report";
import { HudCompatibilityReport } from "./hud-compatibility-report";
import type { LocalizationOverlayAnalysis } from "./localization-conflict-review";

interface CompatibilityModFindingsProps {
  analysis: LocalizationOverlayAnalysis;
  assetWarnings: readonly AssetWarning[];
  dataWarnings: readonly DataWarning[];
  checks: readonly HudCheck[];
  modNames: ReadonlyMap<string, string>;
}

function appendToMap<K, V>(map: Map<K, V[]>, key: K, value: V) {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(value);
}

export function CompatibilityModFindings({
  analysis,
  assetWarnings,
  dataWarnings,
  checks,
  modNames,
}: CompatibilityModFindingsProps) {
  const { t } = useTranslation();
  const localMods = usePersistedStore((state) => state.localMods);
  const modsById = useMemo(
    () => new Map(localMods.map((mod) => [mod.remoteId, mod])),
    [localMods],
  );
  const indexed = useMemo(() => {
    const modIds = new Set<string>();
    const assetsByMod = new Map<string, AssetWarning[]>();
    const dataByMod = new Map<string, DataWarning[]>();
    const hudFindingsByMod = new Map<string, HudCheck[]>();
    const checksByMod = new Map<string, HudCheck[]>();
    const sharedByMod = new Map<
      string,
      LocalizationOverlayAnalysis["protectedResources"][number][]
    >();
    const missingByMod = new Map<
      string,
      LocalizationOverlayAnalysis["inputWarnings"][number][]
    >();
    const unmanagedByMod = new Map<
      string,
      LocalizationOverlayAnalysis["unmanagedVpks"][number][]
    >();
    const excludedSet = new Set(analysis.excludedModIds);

    for (const warning of assetWarnings) {
      modIds.add(warning.modId);
      appendToMap(assetsByMod, warning.modId, warning);
    }
    for (const warning of dataWarnings) {
      modIds.add(warning.modId);
      appendToMap(dataByMod, warning.modId, warning);
    }
    for (const check of checks) {
      appendToMap(checksByMod, check.modId, check);
      if (
        check.status !== "compared" ||
        check.missingPanels.length > 0 ||
        check.console.lines.length > 0
      ) {
        modIds.add(check.modId);
        appendToMap(hudFindingsByMod, check.modId, check);
      }
    }
    for (const resource of analysis.protectedResources) {
      for (const modId of resource.modIds) {
        modIds.add(modId);
        appendToMap(sharedByMod, modId, resource);
      }
    }
    for (const warning of analysis.inputWarnings) {
      modIds.add(warning.modId);
      appendToMap(missingByMod, warning.modId, warning);
    }
    for (const archive of analysis.unmanagedVpks) {
      modIds.add(archive.modId);
      appendToMap(unmanagedByMod, archive.modId, archive);
    }

    return {
      modIds: [...modIds],
      assetsByMod,
      dataByMod,
      hudFindingsByMod,
      checksByMod,
      sharedByMod,
      missingByMod,
      unmanagedByMod,
      excludedSet,
    };
  }, [analysis, assetWarnings, dataWarnings, checks]);

  return (
    <div className='space-y-1'>
      {indexed.modIds.map((modId) => {
        const assets = indexed.assetsByMod.get(modId) ?? [];
        const data = indexed.dataByMod.get(modId) ?? [];
        const hud = indexed.hudFindingsByMod.get(modId) ?? [];
        const differences = hud.filter(
          (check) => check.status === "compared",
        ).length;
        const incomplete = hud.length - differences;
        const shared = indexed.sharedByMod.get(modId) ?? [];
        const missing = indexed.missingByMod.get(modId) ?? [];
        const unmanaged = indexed.unmanagedByMod.get(modId) ?? [];
        const modChecks = indexed.checksByMod.get(modId) ?? [];
        const labels = [
          shared.length > 0
            ? t("myMods.compatibility.sharedFiles", { count: shared.length })
            : "",
          missing.length > 0 ? t("myMods.compatibility.missingFilesTitle") : "",
          unmanaged.length > 0
            ? t("myMods.compatibility.unmanagedFilesTitle")
            : "",
          assets.length + data.length > 0
            ? t("myMods.compatibility.resourceFindings", {
                count: assets.length + data.length,
              })
            : "",
          differences > 0
            ? t("myMods.compatibility.layoutDifferences", {
                count: differences,
              })
            : "",
          incomplete > 0
            ? t("myMods.compatibility.uncheckedLayouts", { count: incomplete })
            : "",
        ].filter(Boolean);
        return (
          <CompatibilityModRow
            key={modId}
            modId={modId}
            mod={modsById.get(modId)}
            name={modNames.get(modId) ?? modId}
            labels={labels}>
            <div className='space-y-4'>
              <CopyCompatibilityFindings
                analysis={analysis}
                modNames={modNames}
                modId={modId}
              />
              {indexed.excludedSet.has(modId) ? (
                <p className='text-muted-foreground'>
                  {t("myMods.compatibility.usingOriginalFiles")}
                </p>
              ) : null}
              {shared.length > 0 ? (
                <section className='space-y-2'>
                  <p className='font-medium'>
                    {t("myMods.compatibility.sharedTitle")}
                  </p>
                  <p className='text-muted-foreground leading-relaxed'>
                    {t("myMods.compatibility.sharedDescription")}
                  </p>
                  <ul className='space-y-2 text-muted-foreground'>
                    {shared.map((resource) => (
                      <li key={resource.filePath}>
                        <code className='break-all'>{resource.filePath}</code>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {missing.length > 0 ? (
                <section className='space-y-2'>
                  <p>{t("myMods.compatibility.missingFilesDescription")}</p>
                  {missing
                    .flatMap((warning) => warning.filePaths)
                    .map((path) => (
                      <code
                        key={path}
                        className='block break-all text-muted-foreground'>
                        {path}
                      </code>
                    ))}
                </section>
              ) : null}
              {unmanaged.length > 0 ? (
                <section className='space-y-2'>
                  <p>{t("myMods.compatibility.unmanagedFilesDescription")}</p>
                  {unmanaged.map((archive) => (
                    <code
                      key={archive.filePath}
                      className='block break-all text-muted-foreground'>
                      {archive.filePath}
                    </code>
                  ))}
                </section>
              ) : null}
              <CompatibilityWarnings
                embedded
                assetWarnings={assets}
                dataWarnings={data}
                modNames={modNames}
              />
              <HudCompatibilityReport
                expanded
                checks={modChecks}
                modNames={modNames}
              />
            </div>
          </CompatibilityModRow>
        );
      })}
    </div>
  );
}
