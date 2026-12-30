import { toast } from "@deadlock-mods/ui/components/sonner";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { AddSkinsActions } from "@/components/skins/add-skins-actions";
import { AssignModDialog } from "@/components/skins/assign-mod-dialog";
import { HeroLine } from "@/components/skins/hero-line";
import { HeroPageHeader } from "@/components/skins/hero-page-header";
import { HeroSkinsEmpty } from "@/components/skins/hero-skins-empty";
import { HeroSoundsSection } from "@/components/skins/hero-sounds-section";
import { ShuffleGrid } from "@/components/skins/shuffle-grid";
import { ShuffleHintLine } from "@/components/skins/shuffle-hint-line";
import { SkinModeSwitch } from "@/components/skins/skin-mode-switch";
import { SkinPreviewPanel } from "@/components/skins/skin-preview-panel";
import type { SkinPreviewStatus } from "@/components/skins/skin-preview.types";
import type { HeroLibrary } from "@/components/skins/types";
import type { useShuffle } from "@/components/skins/use-shuffle";
import { WearGrid } from "@/components/skins/wear-grid";
import { WearHintLine } from "@/components/skins/wear-hint-line";
import { SkinPickDetails } from "@/components/wardrobe/skin-pick-details";
import { SkinPickerGrid } from "@/components/wardrobe/skin-picker-grid";
import { useSkinPicker } from "@/components/wardrobe/use-skin-picker";
import type { useHeroSelection } from "@/hooks/use-hero-selection";
import { useGameRunning } from "@/hooks/use-mod-health";
import useUninstall from "@/hooks/use-uninstall";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import {
  withHeroesInShuffle,
  withHeroesOutOfShuffle,
  withPoolEntries,
} from "@/lib/mods/hero-shuffle";
import { canRandomizeMod } from "@/lib/mods/skin-randomizer";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { usePersistedStore } from "@/lib/store";
import type { LocalMod } from "@/types/mods";

const NO_MODS: HeroModGroup<LocalMod> = {
  skins: [],
  sounds: [],
  extras: [],
  activeSkins: [],
  activeSounds: [],
  activeExtras: [],
};

interface HeroPageProps {
  hero: string;
  library: HeroLibrary;
  shuffle: ReturnType<typeof useShuffle>;
  heroSelection: ReturnType<typeof useHeroSelection>;
  previewOpen: boolean;
  onPreviewOpenChange: (open: boolean) => void;
}

/** One hero's skins and sounds. Mount it per hero, so its own state starts over. */
export const HeroPage = ({
  hero,
  library,
  shuffle,
  heroSelection,
  previewOpen,
  onPreviewOpenChange,
}: HeroPageProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { entries, groups, isVisible, mods, removed } = library;
  const { selection, change, progress } = shuffle;
  const group = groups.get(hero) ?? NO_MODS;
  const { activeSkins } = group;
  const shown = {
    ...group,
    skins: group.skins.filter(isVisible),
    sounds: group.sounds.filter(isVisible),
    extras: group.extras.filter(isVisible),
  };
  const { skins, sounds, extras } = shown;
  const index = entries.findIndex((entry) => entry.hero === hero);
  const entry = entries[index];
  const inShuffle = entry?.shuffle ?? null;

  const updateModsFilters = usePersistedStore(
    (state) => state.updateModsFilters,
  );
  const setHeroOverride = usePersistedStore((state) => state.setHeroOverride);
  const restoreHeroMod = usePersistedStore((state) => state.restoreHeroMod);
  const swapsOn = usePersistedStore(nextMatchSkinsOn);
  const gameRunning = useGameRunning();
  const { select, remove, busyHero } = heroSelection;
  const { uninstall } = useUninstall();
  const busy = busyHero !== null || progress !== null;
  const picker = useSkinPicker(
    inShuffle ? null : hero,
    gameRunning && swapsOn ? "nextMatch" : null,
    { disabled: busy },
  );
  const [assigning, setAssigning] = useState(false);
  // Undefined follows what the hero wears. In Shuffle that stays a surprise, so
  // the preview starts on the default look.
  const [viewed, setViewed] = useState<string | null | undefined>();
  const wornId = inShuffle
    ? null
    : ((picker ? picker.selected : activeSkins[0])?.remoteId ?? null);
  const viewedId = viewed === undefined ? wornId : viewed;
  const viewedMod = skins.find((mod) => mod.remoteId === viewedId) ?? null;
  const shownId = previewOpen ? (viewedMod?.remoteId ?? null) : undefined;

  const view = (mod: LocalMod | null) => {
    const id = mod?.remoteId ?? null;
    const closes = previewOpen && shownId === id;
    setViewed(id);
    onPreviewOpenChange(!closes);
  };
  const wear = (mod: LocalMod | null) => {
    if (picker) picker.choose(mod?.remoteId ?? null);
    else void select(hero, mod, "skin");
  };
  const previewStatus = (): SkinPreviewStatus => {
    if (inShuffle) {
      const ticked = viewedMod
        ? selection.randomizerSkins[viewedMod.remoteId]
        : selection.randomizerDefaultHeroes[hero];
      return ticked ? "inShuffle" : "notInShuffle";
    }
    if (picker?.pendingName && viewedId === wornId) return picker.timing;
    const worn =
      picker || !viewedMod
        ? viewedId === wornId
        : activeSkins.includes(viewedMod);
    return worn ? "equipped" : "notEquipped";
  };

  const canWearViewed =
    !picker ||
    (!picker.busy &&
      picker.cards.some(
        ({ card }) =>
          card.remoteId === viewedId && card.availability === "ready",
      ));

  const canEdit = (mod: LocalMod) => {
    const state = usePersistedStore.getState();
    const pick = state.ownSkinPicks.find(
      (saved) =>
        saved.profileId === state.activeProfileId &&
        saved.remoteId === mod.remoteId,
    );
    if (pick) toast.info(t("wardrobe.inUse", { hero: pick.heroKey }));
    return !pick;
  };
  const modActions = {
    onRemove: (mod: LocalMod) => {
      if (canEdit(mod)) void remove(hero, mod);
    },
    onDelete: (mod: LocalMod) => {
      if (canEdit(mod)) void uninstall(mod, true);
    },
  };
  const addActions = (
    <AddSkinsActions
      hero={hero}
      onAssign={() => setAssigning(true)}
      onBrowse={() => {
        updateModsFilters({
          selectedHeroes: [hero],
          filterMode: "include",
          searchQuery: "",
          showFavoritesOnly: false,
        });
        navigate("/mods");
      }}
      primary={skins.length === 0}
    />
  );
  const tickable = [
    null,
    ...skins.filter(canRandomizeMod).map((mod) => mod.remoteId),
  ];
  const activeIds = new Set(
    [...group.activeSounds, ...group.activeExtras].map((mod) => mod.remoteId),
  );
  const neighbour = (step: number) =>
    entries[(index + step + entries.length) % entries.length]?.hero ?? hero;

  return (
    <div className='hero-skins-page relative flex h-full min-w-0'>
      <div className='flex min-w-0 flex-1 flex-col gap-6 overflow-y-auto px-8 pb-8 *:shrink-0'>
        <HeroPageHeader
          hero={hero}
          line={
            <HeroLine
              group={group}
              hero={hero}
              isVisible={isVisible}
              picker={picker}
              shuffle={inShuffle}
            />
          }
          modeSwitch={
            <SkinModeSwitch
              canShuffle={skins.length > 0 || inShuffle !== null}
              disabled={busy}
              inShuffle={inShuffle !== null}
              onChange={(next) =>
                change(
                  next
                    ? withHeroesInShuffle(groups, selection, [hero], isVisible)
                    : withHeroesOutOfShuffle(selection, [hero]),
                )
              }
            />
          }
          next={neighbour(1)}
          previous={neighbour(-1)}
        />
        {skins.length === 0 && !picker?.hasSkins ? (
          <HeroSkinsEmpty actions={addActions} hero={hero} />
        ) : (
          <section
            aria-label={t("skins.skinsSection")}
            className='flex flex-col gap-4'>
            {inShuffle ? (
              <>
                <ShuffleHintLine
                  allTicked={tickable.every((id) =>
                    id === null
                      ? selection.randomizerDefaultHeroes[hero]
                      : selection.randomizerSkins[id],
                  )}
                  count={inShuffle.count}
                  disabled={busy}
                  hasDefault={selection.randomizerDefaultHeroes[hero] === true}
                  hero={hero}
                  onResume={() =>
                    change({ ...selection, skinRandomizerEnabled: true })
                  }
                  onSelectAll={() =>
                    change(withPoolEntries(selection, hero, tickable, true))
                  }
                  paused={inShuffle.paused}
                />
                <ShuffleGrid
                  {...modActions}
                  disabled={busy}
                  group={shown}
                  hero={hero}
                  onTick={(remoteId, included) =>
                    change(
                      withPoolEntries(selection, hero, [remoteId], included),
                    )
                  }
                  onView={view}
                  selection={selection}
                  viewedId={shownId}
                />
              </>
            ) : (
              <>
                <div aria-live='polite' className='flex flex-col gap-1'>
                  <WearHintLine group={group} hero={hero} picker={picker} />
                  {picker && <SkinPickDetails inline picker={picker} />}
                </div>
                {picker ? (
                  <SkinPickerGrid
                    {...modActions}
                    onView={view}
                    picker={picker}
                    viewedId={shownId}
                  />
                ) : (
                  <WearGrid
                    {...modActions}
                    disabled={busy}
                    group={shown}
                    hero={hero}
                    onView={view}
                    onWear={wear}
                    viewedId={shownId}
                  />
                )}
              </>
            )}
            {addActions}
          </section>
        )}
        {sounds.length > 0 && (
          <HeroSoundsSection
            {...modActions}
            activeIds={activeIds}
            disabled={busy}
            hero={hero}
            hint={t("skins.soundsHint")}
            mods={sounds}
            onToggle={(mod) => void select(hero, mod, "sound")}
            title={t("skins.sounds")}
          />
        )}
        {extras.length > 0 && (
          <HeroSoundsSection
            {...modActions}
            activeIds={activeIds}
            disabled={busy}
            hero={hero}
            hint={t("skins.extrasHint")}
            mods={extras}
            onToggle={(mod) => void select(hero, mod, "extra")}
            title={t("skins.extras")}
          />
        )}
      </div>
      {previewOpen && (
        <SkinPreviewPanel
          hero={hero}
          mod={viewedMod}
          onClose={() => onPreviewOpenChange(false)}
          onWear={() => wear(viewedMod)}
          status={previewStatus()}
          wearDisabled={busy || !canWearViewed}
        />
      )}
      <AssignModDialog
        hero={hero}
        hidden={removed}
        mods={mods.filter(isVisible)}
        onAssign={(mod) => {
          if (!canEdit(mod)) return;
          setHeroOverride(mod.remoteId, hero);
          restoreHeroMod(mod.remoteId);
          setAssigning(false);
        }}
        onOpenChange={setAssigning}
        open={assigning}
      />
    </div>
  );
};
