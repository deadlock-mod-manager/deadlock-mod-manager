import { Button } from "@deadlock-mods/ui/components/button";
import {
  AlertTriangle,
  Plus,
  RefreshCw,
  Unplug,
} from "@deadlock-mods/ui/icons";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { isSquadsHud } from "@/lib/constants";
import {
  ownSkinSourcesWhileClosed,
  swappableOwnSkins,
  useHotSwapStatus,
} from "@/lib/squads/hot-swap";
import {
  loadedLook,
  type PickStatus,
  pendingPickTiming,
  pickWaitsForClose,
  type WardrobeMode,
  type WardrobeSkin,
  wardrobeHeroState,
} from "@/lib/squads/wardrobe";
import { wardrobeAudience } from "@/lib/squads/wardrobe-audience";
import { wardrobePickStatus } from "@/lib/squads/wardrobe-pick-status";
import { usePersistedStore } from "@/lib/store";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";
import { ModStatus } from "@/types/mods";
import { useWardrobeCatalog } from "./use-wardrobe-catalog";
import { useWardrobePick } from "./use-wardrobe-pick";
import { useWardrobeSquads } from "./use-wardrobe-squads";
import { WardrobeAudienceCaption } from "./wardrobe-audience-caption";
import { WardrobeHeroBanner } from "./wardrobe-hero-banner";
import { WardrobeHeroRail } from "./wardrobe-hero-rail";
import { WardrobeNotice } from "./wardrobe-notice";
import { WardrobePickStatus } from "./wardrobe-pick-status";
import { WardrobeSkinCard } from "./wardrobe-skin-card";
import { WardrobeStage } from "./wardrobe-stage";

/** The heroes and their skins; `mode` says what a pick does. */
export const WardrobeBoard = ({ mode }: { mode: WardrobeMode }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const requestedHero = useWardrobeDialog((s) => s.hero);
  const [chosenHero, setChosenHero] = useState(requestedHero);
  const [previewed, setPreviewed] = useState<{
    hero: string;
    skin: WardrobeSkin | null;
  } | null>(null);
  const {
    profileId,
    groups,
    visible,
    heroes,
    mains,
    picks,
    pickedHeroes,
    loaded,
    overlayPicks,
  } = useWardrobeCatalog(mode, requestedHero);
  const updateModsFilters = usePersistedStore(
    (state) => state.updateModsFilters,
  );
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const mainPriorities = usePersistedStore((state) => state.mainPriorities);
  const setMainHeroes = usePersistedStore((state) => state.setMainHeroes);
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const { squads, selfSteamId } = useWardrobeSquads();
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
  const { pick, putOn } = useWardrobePick(profileId);

  const hero =
    heroes.find((entry) => entry.hero === chosenHero)?.hero ??
    mains[0]?.hero ??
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
  const status: PickStatus | null = wardrobePickStatus({
    mode,
    hero,
    applying,
    putOn,
    pending: state.pending,
    live: state.live,
    hotSwapStatus,
  });
  const waitsForClose =
    status !== null && pickWaitsForClose(status, hotSwapStatus);
  const timing = pendingPickTiming(status, waitsForClose);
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

  const visibleSkinCount = skins.filter((mod) =>
    visible.has(mod.remoteId),
  ).length;
  const roster = { heroes: mainHeroes, priorities: mainPriorities };
  const audience = wardrobeAudience({
    hero,
    roster,
    shareSkins,
    wearsSkin: selected !== null,
    squads,
    selfSteamId,
  });

  return (
    <div className='flex flex-col'>
      <WardrobeHeroRail
        heroes={heroes}
        mains={mains}
        onRosterChange={(next) => setMainHeroes(next.heroes, next.priorities)}
        onSelect={setChosenHero}
        picked={pickedHeroes}
        roster={roster}
        selected={hero}
      />
      <div className='flex flex-col gap-5 px-6 pt-5 pb-[23px]'>
        <WardrobeHeroBanner
          hero={hero}
          selected={selected}
          skinCount={visibleSkinCount}
          status={
            status && (
              <WardrobePickStatus
                // A pick that waits for the close changes no icon this session.
                iconHudLoaded={iconHudLoaded && !waitsForClose}
                status={status}
              />
            )
          }
          timing={timing}
          wearingNow={wearingNow}
        />
        <div
          className='flex flex-col gap-6 md:flex-row md:items-start'
          onPointerLeave={() => setPreviewed(null)}>
          <WardrobeStage
            caption={
              <WardrobeAudienceCaption audience={audience} hero={hero} />
            }
            hero={hero}
            previewed={previewed?.hero === hero ? previewed : null}
            selected={selected}
          />
          <div className='grid min-w-0 flex-1 grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3'>
            {sources.data === null ? (
              <WardrobeNotice
                description={t("wardrobe.unmounted.description")}
                icon={<Unplug />}
                title={t("wardrobe.unmounted.title")}
              />
            ) : sources.isError ? (
              <WardrobeNotice
                action={
                  <Button
                    icon={<RefreshCw />}
                    isLoading={sources.isFetching}
                    onClick={() => sources.refetch()}
                    size='sm'>
                    {t("wardrobe.checkFailed.action")}
                  </Button>
                }
                description={t("wardrobe.checkFailed.description")}
                icon={<AlertTriangle />}
                title={t("wardrobe.checkFailed.title")}
              />
            ) : (
              <>
                {(hasVisibleSkin || wearsSkin) &&
                  state.cards
                    .filter(
                      (card) =>
                        card.remoteId === null || visible.has(card.remoteId),
                    )
                    .sort(
                      (a, b) =>
                        Number(a.remoteId === null) -
                        Number(b.remoteId === null),
                    )
                    .map((card) => {
                      const mod =
                        card.remoteId === null
                          ? null
                          : (modById.get(card.remoteId) ?? null);
                      return (
                        <WardrobeSkinCard
                          busy={mode === "now" && pick.isPending}
                          card={card}
                          hero={hero}
                          key={card.remoteId ?? "default"}
                          mode={mode}
                          mod={mod}
                          onPick={() =>
                            pick.mutate({ hero, remoteId: card.remoteId, mode })
                          }
                          onPreview={() => setPreviewed({ hero, skin: mod })}
                          onVersionChosen={() => sources.refetch()}
                          timing={timing}
                        />
                      );
                    })}
                {!hasVisibleSkin && (
                  <WardrobeNotice
                    action={
                      <Button icon={<Plus />} onClick={browseSkins} size='sm'>
                        {t("wardrobe.emptyHero.action")}
                      </Button>
                    }
                    description={t("wardrobe.emptyHero.description", { hero })}
                    icon={<Plus />}
                    title={t("wardrobe.emptyHero.title", { hero })}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
