import { DeadlockHeroes } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  AlertTriangle,
  Plus,
  RefreshCw,
  Unplug,
} from "@deadlock-mods/ui/icons";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useIsHeroAvailable } from "@/hooks/use-player-stats";
import { isSquadsHud } from "@/lib/constants";
import { groupModsByHero } from "@/lib/mods/hero-mods";
import { filterHiddenNSFWItems } from "@/lib/mods/nsfw-visibility";
import {
  ownSkinSourcesWhileClosed,
  swappableOwnSkins,
  useHotSwapStatus,
  useOverlayPicks,
} from "@/lib/squads/hot-swap";
import { getSquadsOverlayStatus } from "@/lib/squads/next-match-commands";
import { requestReception } from "@/lib/squads/reception";
import {
  loadedLook,
  type PickStatus,
  pickApplyProblem,
  pickNowOutcome,
  pickStatus,
  pickToastId,
  pickWaitsForClose,
  type WardrobeMode,
  wardrobeHeroes,
  wardrobeHeroState,
} from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";
import { isGameRunning } from "@/lib/tauri-commands";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";
import { ModStatus } from "@/types/mods";
import { WardrobeHeroRail } from "./wardrobe-hero-rail";
import { WardrobeNotice } from "./wardrobe-notice";
import { pickStatusText, WardrobePickStatus } from "./wardrobe-pick-status";
import { WardrobeSkinCard } from "./wardrobe-skin-card";
import { WardrobeStage } from "./wardrobe-stage";

type HeroPick = { hero: string; remoteId: string | null; mode: WardrobeMode };

/** How often the open wardrobe asks whether the game has loaded a pick. */
const LOADED_POLL_MS = 5_000;

const NO_HIDDEN: ReadonlySet<string> = new Set();

const wornSkinIds = (hero: string) =>
  groupModsByHero(usePersistedStore.getState().localMods, {
    includeExtras: false,
    hidden: NO_HIDDEN,
  })
    .get(hero)
    ?.activeSkins.map((mod) => mod.remoteId) ?? [];

/** The heroes and their skins; `mode` says what a pick does. */
export const WardrobeBoard = ({ mode }: { mode: WardrobeMode }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const localMods = usePersistedStore((state) => state.localMods);
  const hideNSFW = usePersistedStore((state) => state.nsfwSettings.hideNSFW);
  const hiddenHeroMods = usePersistedStore((state) => state.hiddenHeroMods);
  const profileId = usePersistedStore((state) => state.activeProfileId);
  const ownSkinPicks = usePersistedStore((state) => state.ownSkinPicks);
  const setOwnSkinPick = usePersistedStore((state) => state.setOwnSkinPick);
  const updateModsFilters = usePersistedStore(
    (state) => state.updateModsFilters,
  );
  // The launch takes the HUD out of the profile while it does not match the game's layout.
  const iconHudLoaded = usePersistedStore((state) =>
    state.localMods.some(
      (mod) =>
        isSquadsHud(mod) &&
        mod.status === ModStatus.Installed &&
        state.isModEnabledInCurrentProfile(mod.remoteId),
    ),
  );
  const hotSwapStatus = useHotSwapStatus((state) => state.status);
  const overlayPicks = useOverlayPicks((state) => state.picks);
  const isHeroAvailable = useIsHeroAvailable();
  const askedHero = useWardrobeDialog((s) => s.hero);
  const [chosenHero, setChosenHero] = useState(askedHero);
  // How the last pick made with the game closed went; it is not pending after.
  const [putOn, setPutOn] = useState<{
    hero: string;
    status: PickStatus;
  } | null>(null);

  // The next-match engine's grouping, so "Now" still sees a worn skin the
  // lists hide; hidden skins are only left out of what is drawn.
  const groups = useMemo(
    () =>
      groupModsByHero(localMods, { includeExtras: false, hidden: NO_HIDDEN }),
    [localMods],
  );
  const visible = useMemo(
    () =>
      new Set(
        (filterHiddenNSFWItems(localMods, hideNSFW) ?? [])
          .filter((mod) => !hiddenHeroMods[mod.remoteId])
          .map((mod) => mod.remoteId),
      ),
    [localMods, hideNSFW, hiddenHeroMods],
  );
  const heroes = useMemo(
    () =>
      wardrobeHeroes(
        Object.values(DeadlockHeroes).filter(isHeroAvailable),
        new Map(
          [...groups]
            .map(([hero, group]): [string, number] => [
              hero,
              group.skins.filter((mod) => visible.has(mod.remoteId)).length,
            ])
            .filter(([, count]) => count > 0),
        ),
      ),
    [groups, visible, isHeroAvailable],
  );
  const overlay = useQuery({
    queryKey: ["squads-overlay-status"],
    queryFn: getSquadsOverlayStatus,
    enabled: mode === "nextMatch",
    refetchInterval: LOADED_POLL_MS,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });
  const loaded = useMemo(
    () => (mode === "nextMatch" ? (overlay.data?.loadedByGame ?? []) : []),
    [mode, overlay.data],
  );
  const picks = useMemo(
    () =>
      new Map(
        ownSkinPicks
          .filter((pick) => pick.profileId === profileId)
          .map((pick) => [pick.heroKey, pick.remoteId]),
      ),
    [ownSkinPicks, profileId],
  );
  const pickedHeroes = useMemo(
    () =>
      new Set(
        [...picks].flatMap(([hero, remoteId]) => {
          const group = groups.get(hero);
          const ids = group?.skins.map((mod) => mod.remoteId) ?? [];
          const installed = group?.activeSkins.map((mod) => mod.remoteId);
          return wardrobeHeroState(
            ids,
            installed ?? [],
            undefined,
            remoteId,
            loadedLook(hero, remoteId, loaded, overlayPicks),
          ).pending
            ? [hero]
            : [];
        }),
      ),
    [picks, groups, loaded, overlayPicks],
  );

  const hero =
    heroes.find((entry) => entry.hero === chosenHero)?.hero ??
    heroes[0]?.hero ??
    null;
  const group = hero ? groups.get(hero) : undefined;
  const skins = useMemo(
    () =>
      [...(group?.skins ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [group],
  );
  const skinIds = skins.map((mod) => mod.remoteId);

  const sources = useQuery({
    queryKey: [
      "wardrobe-skins",
      mode === "now",
      profileId,
      skins.map((mod) => `${mod.remoteId}:${mod.status}`),
    ],
    queryFn: () =>
      mode === "now"
        ? ownSkinSourcesWhileClosed(skinIds)
        : swappableOwnSkins(skinIds),
    enabled: skinIds.length > 0,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });

  const pick = useMutation({
    // With the game closed, the cycle puts the pick on as at game close.
    mutationFn: async ({
      hero: heroKey,
      remoteId,
      mode: pickMode,
    }: HeroPick): Promise<PickStatus | null> => {
      const saved = { profileId, heroKey, remoteId };
      if (pickMode !== "now") {
        const before = useHotSwapStatus.getState().status;
        setOwnSkinPick(saved);
        await requestReception("change");
        return pickApplyProblem(before, useHotSwapStatus.getState().status);
      }
      // The mode follows a 5 s poll, so the game may have started since.
      if (await isGameRunning().catch(() => true)) {
        return { kind: "gameStarted" };
      }
      const wornBefore = wornSkinIds(heroKey);
      setOwnSkinPick(saved);
      await requestReception("change");
      const store = usePersistedStore.getState();
      const { status, drop } = pickNowOutcome(
        remoteId,
        wornBefore,
        wornSkinIds(heroKey),
        store.ownSkinPicks.some(
          (kept) =>
            kept.profileId === profileId &&
            kept.heroKey === heroKey &&
            kept.remoteId === remoteId,
        ),
      );
      if (drop) store.dropOwnSkinPicks([saved]);
      return status;
    },
    onSuccess: (status, { hero: heroKey, mode: pickMode }) => {
      if (pickMode === "now" && status) setPutOn({ hero: heroKey, status });
      if (!status || status.kind === "applied") return;
      // The apply at game close toasts a failed pick with the same id.
      toast.warning(
        status.kind === "notApplied"
          ? t("wardrobe.pickFailed", { hero: heroKey })
          : pickStatusText(t, status),
        {
          id:
            pickMode === "now" ? pickToastId(heroKey) : "wardrobe-pick-problem",
        },
      );
    },
  });

  if (!hero) return null;

  const state = wardrobeHeroState(
    skinIds,
    group?.activeSkins.map((mod) => mod.remoteId) ?? [],
    sources.data ?? undefined,
    picks.get(hero),
    loadedLook(hero, picks.get(hero), loaded, overlayPicks),
  );
  const modById = new Map(skins.map((mod) => [mod.remoteId, mod]));
  const selectedId = state.cards.find((card) => card.selected)?.remoteId;
  const selected = selectedId ? (modById.get(selectedId) ?? null) : null;
  const wearingNow =
    mode !== "now" && state.pending
      ? state.cards
          .filter((card) => card.now)
          .map((card) =>
            card.remoteId === null
              ? t("skins.default")
              : (modById.get(card.remoteId)?.name ?? ""),
          )
          .join(", ")
      : null;
  const applying = pick.isPending && pick.variables?.hero === hero;
  const status: PickStatus | null =
    mode === "now"
      ? applying
        ? { kind: "applying" }
        : putOn?.hero === hero
          ? putOn.status
          : null
      : state.pending
        ? pickStatus(hero, hotSwapStatus, applying)
        : state.live
          ? { kind: "live" }
          : null;
  const waitsForClose =
    status !== null && pickWaitsForClose(status, hotSwapStatus);
  const hasVisibleSkin = skins.some((mod) => visible.has(mod.remoteId));
  // A hidden skin worn now still gets the grid, so Default can take it off.
  const wearsSkin = state.cards.some(
    (card) => card.now && card.remoteId !== null,
  );

  const browseSkins = () => {
    updateModsFilters({
      selectedHeroes: [hero],
      selectedCategories: [],
      selectedCategoryKeys: [],
    });
    navigate("/mods");
  };

  return (
    <div className='flex flex-col gap-5 *:shrink-0'>
      <WardrobeHeroRail
        heroes={heroes}
        onSelect={setChosenHero}
        picked={pickedHeroes}
        selected={hero}
      />
      <WardrobeStage
        hero={hero}
        selected={selected}
        status={
          status && (
            <WardrobePickStatus
              // A pick that waits for the close changes no icon this session.
              iconHudLoaded={iconHudLoaded && !waitsForClose}
              status={status}
            />
          )
        }
        wearingNow={wearingNow}
      />
      <div className='flex flex-col gap-5 pt-1 pb-6'>
        {sources.data === null ? (
          <WardrobeNotice
            description={t("wardrobe.unmounted.description")}
            icon={<Unplug className='h-6 w-6' />}
            title={t("wardrobe.unmounted.title")}
          />
        ) : sources.isError ? (
          <WardrobeNotice
            action={
              <Button
                icon={<RefreshCw />}
                isLoading={sources.isFetching}
                onClick={() => sources.refetch()}>
                {t("wardrobe.checkFailed.action")}
              </Button>
            }
            description={t("wardrobe.checkFailed.description")}
            icon={<AlertTriangle className='h-6 w-6' />}
            title={t("wardrobe.checkFailed.title")}
          />
        ) : (
          <>
            {(hasVisibleSkin || wearsSkin) && (
              <div className='grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3'>
                {state.cards
                  .filter(
                    (card) =>
                      card.remoteId === null || visible.has(card.remoteId),
                  )
                  .map((card) => (
                    <WardrobeSkinCard
                      busy={mode === "now" && pick.isPending}
                      card={card}
                      hero={hero}
                      key={card.remoteId ?? "default"}
                      mode={mode}
                      mod={
                        card.remoteId === null
                          ? null
                          : (modById.get(card.remoteId) ?? null)
                      }
                      onPick={() =>
                        pick.mutate({ hero, remoteId: card.remoteId, mode })
                      }
                      onVersionChosen={() => sources.refetch()}
                      waitsForClose={waitsForClose}
                    />
                  ))}
              </div>
            )}
            {!hasVisibleSkin && (
              <WardrobeNotice
                action={
                  <Button icon={<Plus />} onClick={browseSkins}>
                    {t("wardrobe.emptyHero.action")}
                  </Button>
                }
                description={t("wardrobe.emptyHero.description", { hero })}
                icon={<Plus className='h-6 w-6' />}
                title={t("wardrobe.emptyHero.title", { hero })}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
};
