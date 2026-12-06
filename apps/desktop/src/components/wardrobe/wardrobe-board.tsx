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
  pickWaitsForClose,
  type WardrobeMode,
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
import { WardrobeHeroRail } from "./wardrobe-hero-rail";
import { WardrobeNotice } from "./wardrobe-notice";
import { WardrobePickStatus } from "./wardrobe-pick-status";
import { WardrobeSkinCard } from "./wardrobe-skin-card";
import { WardrobeStage } from "./wardrobe-stage";

/** The heroes and their skins; `mode` says what a pick does. */
export const WardrobeBoard = ({ mode }: { mode: WardrobeMode }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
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
  } = useWardrobeCatalog(mode);
  const updateModsFilters = usePersistedStore(
    (state) => state.updateModsFilters,
  );
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const mainPriorities = usePersistedStore((state) => state.mainPriorities);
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
  const askedHero = useWardrobeDialog((s) => s.hero);
  const [chosenHero, setChosenHero] = useState(askedHero);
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
  const audience = wardrobeAudience({
    hero,
    roster: { heroes: mainHeroes, priorities: mainPriorities },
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
        onSelect={setChosenHero}
        picked={pickedHeroes}
        selected={hero}
      />
      <div className='flex flex-col gap-6 px-6 pt-6 pb-[23px] md:flex-row md:items-start'>
        <WardrobeStage
          caption={<WardrobeAudienceCaption audience={audience} hero={hero} />}
          hero={hero}
          selected={selected}
        />
        <div className='flex min-w-0 flex-1 flex-col gap-3'>
          <div className='flex flex-col gap-0.5'>
            <h3 className='truncate font-extrabold text-2xl text-foreground leading-[31px]'>
              {hero}
            </h3>
            <p className='text-muted-foreground text-xs leading-4'>
              {t("squads.heroes.wardrobe.skinCount", {
                count: visibleSkinCount,
              })}
            </p>
            {wearingNow !== null && (
              <p className='flex min-w-0 items-baseline gap-2 text-muted-foreground text-xs'>
                {t("wardrobe.wearing")}
                <span className='truncate text-foreground'>{wearingNow}</span>
              </p>
            )}
          </div>
          <div aria-live='polite' role='status'>
            {status && (
              <WardrobePickStatus
                // A pick that waits for the close changes no icon this session.
                iconHudLoaded={iconHudLoaded && !waitsForClose}
                status={status}
              />
            )}
          </div>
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
                      Number(a.remoteId === null) - Number(b.remoteId === null),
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
  );
};
