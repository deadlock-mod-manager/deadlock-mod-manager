import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import { PlusIcon, TrashIcon } from "@phosphor-icons/react";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import { useModelConflictInstall } from "@/hooks/use-model-conflict-install";
import { getErrorMessage } from "@/lib/errors";
import { isInstalledModWithVpks } from "@/lib/mods/installed-helpers";
import { skinSetBuildKey, skinSetModId } from "@/lib/mods/skin-set";
import { usePersistedStore } from "@/lib/store";
import type { LocalMod } from "@/types/mods";
import type { ProfileId } from "@/types/profiles";
import type { SkinSetBuildResult } from "@/types/generated/SkinSetBuildResult";
import type { SkinSetCandidate } from "@/types/generated/SkinSetCandidate";
import type { SkinSetConfig } from "@/types/generated/SkinSetConfig";
import { SkinSetEditor } from "./skin-set-editor";
import {
  captureActiveProfileTarget,
  enabledSkinMods,
  installSkinSet,
  uninstallSkinSet,
} from "./skin-set-install";

type SetInstallState = "installed" | "disabled" | "notInstalled";

const getSetInstallState = (
  localMods: LocalMod[],
  id: string,
): SetInstallState => {
  if (!id) return "notInstalled";
  const mod = localMods.find((m) => m.remoteId === skinSetModId(id));
  if (!mod) return "notInstalled";
  return isInstalledModWithVpks(mod) ? "installed" : "disabled";
};

interface SkinSetInstallation {
  profileId: ProfileId;
  built: SkinSetBuildResult;
  overriding: string[];
}

const emptySet = (defaultLabel: string): SkinSetConfig => ({
  id: "",
  name: "",
  model: "",
  skins: [{ kind: "stock", label: defaultLabel }],
  trigger: { kind: "lookUpCrouch", pitch: 40 },
  textureCap: "max1024",
});

export const SkinSetsPanel = () => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const client = useQueryClient();
  const { mutateAsync: enableMod } = useModelConflictInstall();
  const localMods = usePersistedStore((state) => state.localMods);
  const profileFolder = usePersistedStore(
    (state) => state.getActiveProfile()?.folderName ?? null,
  );
  const [draft, setDraft] = useState(() => emptySet(t("skinSets.defaultSkin")));
  const activeProfileId = usePersistedStore((state) => state.activeProfileId);
  // Changing a mutation's key resets it, so this stays put when a new set's
  // first build assigns its ID.
  const [buildId, setBuildId] = useState(draft.id);
  const [installation, setInstallation] = useState<SkinSetInstallation | null>(
    null,
  );
  const shownInstallation =
    installation?.profileId === activeProfileId ? installation : null;

  const candidates = useQuery({
    queryKey: ["skin-set-candidates", profileFolder],
    queryFn: () =>
      invoke<SkinSetCandidate[]>("list_skin_set_candidates", { profileFolder }),
  });
  const sets = useQuery({
    queryKey: ["skin-sets"],
    queryFn: () => invoke<SkinSetConfig[]>("list_skin_sets"),
  });

  const modName = (modId: string) =>
    localMods.find((mod) => mod.remoteId === modId || mod.id === modId)?.name;
  const candidateLabel = (candidate: SkinSetCandidate) => {
    const name = modName(candidate.modId);
    const siblings = (candidates.data ?? []).filter(
      (c) => c.modId === candidate.modId && c.model === candidate.model,
    );
    if (!name) return candidate.vpkLabel;
    return siblings.length > 1 ? `${name} (${candidate.vpkLabel})` : name;
  };

  const build = useMutation({
    mutationKey: skinSetBuildKey(skinSetModId(buildId)),
    mutationFn: async () => {
      setInstallation(null);
      const target = captureActiveProfileTarget();
      const built = await invoke<SkinSetBuildResult>("build_skin_set", {
        config: draft,
        profileFolder: target.profileFolder,
      });
      // Persist the saved set identity before install so retrying after a cancelled
      // install updates this set rather than creating a duplicate.
      setDraft(built.config);
      void client.invalidateQueries({ queryKey: ["skin-sets"] });
      const hero = (candidates.data ?? []).find(
        (c) => c.model === built.config.model,
      )?.heroName;
      const installed = await installSkinSet(built, enableMod, target, hero);
      return { built, installed, target };
    },
    onSuccess: async ({ built, installed, target }) => {
      if (installed) {
        const donors = built.config.skins.flatMap((slot) =>
          slot.modId ? [slot.modId] : [],
        );
        setInstallation({
          profileId: target.profileId,
          built,
          overriding: await enabledSkinMods(donors, target.profileFolder),
        });
      }
      await client.invalidateQueries({ queryKey: ["skin-sets"] });
    },
  });

  const openSet = (set: SkinSetConfig) => {
    setDraft(set);
    setBuildId(set.id);
    setInstallation(null);
    build.reset();
  };

  const removeSet = useMutation({
    mutationKey: ["skin-set", "delete"],
    mutationFn: (id: string) =>
      uninstallSkinSet(id, async (count) =>
        Boolean(
          await confirm({
            title: t("skinSets.deleteTitle", {
              name: sets.data?.find((set) => set.id === id)?.name ?? draft.name,
            }),
            body: t("skinSets.deleteBody", { count }),
            tone: "destructive",
            icon: TrashIcon,
            actionButton: t("skinSets.deleteSet"),
            cancelButton: t("mods.deleteConfirmCancel"),
          }),
        ),
      ),
    onSuccess: async (removed) => {
      if (!removed) return;
      openSet(emptySet(t("skinSets.defaultSkin")));
      await client.invalidateQueries({ queryKey: ["skin-sets"] });
    },
  });

  const busy = useIsMutating({ mutationKey: ["skin-set"] }) > 0;
  const loadError = candidates.error ?? sets.error ?? removeSet.error;
  const heroCandidates = candidates.data ?? [];
  const canBuild =
    !busy && !!draft.model && !!draft.name.trim() && draft.skins.length > 0;
  const selectedHero = heroCandidates.find(
    (c) => c.model === draft.model,
  )?.heroName;
  const draftInstallState = getSetInstallState(localMods, draft.id);

  return (
    <div className='flex flex-col gap-4 rounded-lg border bg-card/50 p-4'>
      <div className='space-y-1'>
        <h2 className='text-lg font-semibold'>{t("skinSets.title")}</h2>
        <p className='text-sm text-muted-foreground'>
          {t("skinSets.description")}
        </p>
      </div>

      <div className='flex min-h-0 flex-col gap-4 md:flex-row'>
        <nav
          aria-label={t("skinSets.savedSets")}
          className='flex shrink-0 flex-col gap-1 md:w-56'>
          <Button
            variant='outline'
            size='sm'
            disabled={busy}
            onClick={() => openSet(emptySet(t("skinSets.defaultSkin")))}>
            <PlusIcon />
            {t("skinSets.newSet")}
          </Button>
          {(sets.data ?? []).map((set) => {
            const installState = getSetInstallState(localMods, set.id);
            return (
              <Button
                key={set.id}
                variant={set.id === draft.id ? "secondary" : "ghost"}
                size='sm'
                className='justify-between gap-2'
                disabled={busy}
                title={set.name}
                onClick={() => openSet(set)}>
                <span className='flex min-w-0 items-center gap-2'>
                  <span
                    aria-hidden
                    className={
                      installState === "installed"
                        ? "size-2 shrink-0 rounded-full bg-emerald-500"
                        : "size-2 shrink-0 rounded-full bg-muted-foreground/30"
                    }
                  />
                  <span className='truncate'>{set.name}</span>
                </span>
                <span className='shrink-0 text-xs text-muted-foreground tabular-nums'>
                  {set.skins.length}
                </span>
              </Button>
            );
          })}
        </nav>

        <div className='min-w-0 flex-1 space-y-4 border-t pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-4'>
          {candidates.isPending ? (
            <p className='text-sm text-muted-foreground'>
              {t("skinSets.scanning")}
            </p>
          ) : heroCandidates.length === 0 ? (
            <p className='text-sm text-muted-foreground'>
              {t("skinSets.noCandidates")}
            </p>
          ) : (
            <SkinSetEditor
              value={draft}
              onChange={setDraft}
              candidates={heroCandidates}
              candidateLabel={candidateLabel}
              disabled={busy}
            />
          )}

          {loadError || build.error ? (
            <p role='alert' className='text-sm text-destructive'>
              {getErrorMessage(loadError ?? build.error)}
            </p>
          ) : null}

          {shownInstallation ? (
            <div className='rounded-md border bg-muted/40 p-3 text-sm'>
              <p className='font-medium'>
                {t("skinSets.built", {
                  name: shownInstallation.built.config.name,
                  count: shownInstallation.built.config.skins.length,
                })}
              </p>
              <p className='text-muted-foreground'>
                {t("skinSets.builtDetail", {
                  size: (
                    shownInstallation.built.sizeBytes /
                    1024 /
                    1024
                  ).toFixed(1),
                  clips: shownInstallation.built.clips,
                })}
              </p>
              {shownInstallation.overriding.length ? (
                <p className='mt-1 text-amber-500'>
                  {t("skinSets.disableIncluded", {
                    mods: shownInstallation.overriding
                      .map((id) => modName(id) ?? id)
                      .join(", "),
                  })}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className='flex flex-wrap items-center justify-end gap-2 pt-2'>
            <div className='mr-auto flex items-center gap-2'>
              {draft.id ? (
                <Badge
                  variant={
                    draftInstallState === "installed"
                      ? "default"
                      : draftInstallState === "disabled"
                        ? "secondary"
                        : "outline"
                  }>
                  {t(
                    draftInstallState === "installed"
                      ? "skinSets.statusInstalled"
                      : draftInstallState === "disabled"
                        ? "skinSets.statusDisabled"
                        : "skinSets.statusNotInstalled",
                  )}
                </Badge>
              ) : null}
              <span className='text-xs text-muted-foreground'>
                {selectedHero
                  ? t("skinSets.heroSummary", {
                      hero: selectedHero,
                      count: draft.skins.length,
                    })
                  : null}
              </span>
            </div>
            {draft.id ? (
              <Button
                variant='outline'
                size='sm'
                disabled={busy}
                onClick={() => removeSet.mutate(draft.id)}>
                <TrashIcon />
                {t("skinSets.deleteSet")}
              </Button>
            ) : null}
            <Button disabled={!canBuild} onClick={() => build.mutate()}>
              {build.isPending
                ? t("skinSets.building")
                : t(draft.id ? "skinSets.rebuild" : "skinSets.buildInstall")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
