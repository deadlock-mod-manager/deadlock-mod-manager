import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  ownSkinSourcesWhileClosed,
  swappableOwnSkins,
  useHotSwapStatus,
} from "@/lib/squads/hot-swap";
import { requestReception } from "@/lib/squads/reception";
import {
  loadedLook,
  PAUSED_PICK,
  pendingPickTiming,
  pickWaitsForClose,
  type WardrobeCard,
  type WardrobeMode,
  wardrobeHeroState,
} from "@/lib/squads/wardrobe";
import { wardrobePickStatus } from "@/lib/squads/wardrobe-pick-status";
import { usePersistedStore } from "@/lib/store";
import type { LocalMod } from "@/types/mods";
import { useWardrobeCatalog } from "./use-wardrobe-catalog";
import { useWardrobeLaunchOnly } from "./use-wardrobe-launch-only";
import { useWardrobePick } from "./use-wardrobe-pick";

export type SkinPicker = NonNullable<ReturnType<typeof useSkinPicker>>;

/** A null mode leaves the ordinary profile installer in charge. */
export const useSkinPicker = (
  hero: string | null,
  mode: WardrobeMode | null,
  {
    disabled = false,
    hideWornSkin = false,
  }: { disabled?: boolean; hideWornSkin?: boolean } = {},
) => {
  const { t } = useTranslation();
  const {
    profileId,
    groups,
    visible,
    picks,
    pickedHeroes,
    loaded,
    overlayPicks,
  } = useWardrobeCatalog(mode);
  const group = hero ? groups?.get(hero) : undefined;
  const skins = group?.skins ?? [];
  const skinIds = skins.map((mod) => mod.remoteId);
  const { pick, putOn } = useWardrobePick(profileId);
  const hotSwapStatus = useHotSwapStatus((state) => state.status);
  const sources = useQuery({
    queryKey: [
      "wardrobe-skins",
      mode === "now",
      profileId,
      skins.map((mod) => [mod.remoteId, mod.status]),
    ],
    queryFn: () =>
      mode === "now"
        ? ownSkinSourcesWhileClosed(skinIds)
        : swappableOwnSkins(skinIds),
    enabled: mode !== null && skinIds.length > 0,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });
  const launchOnly = useWardrobeLaunchOnly({
    enabled: mode === "nextMatch",
    profileId,
    hero,
    pick: hero ? picks.get(hero) : undefined,
    launch: group?.activeSkins.map((mod) => mod.remoteId) ?? [],
    sources: sources.data,
  });
  const undo = useMutation({
    mutationFn: async ({
      heroKey,
      remoteId,
      worn,
    }: {
      heroKey: string;
      remoteId: string | null;
      worn: string | null | undefined;
    }) => {
      const state = usePersistedStore.getState();
      if (
        state.activeProfileId !== profileId ||
        state.isSwitching ||
        !state.ownSkinPicks.some(
          (pick) =>
            pick.profileId === profileId &&
            pick.heroKey === heroKey &&
            pick.remoteId === remoteId,
        )
      )
        return;
      if (worn === undefined) {
        state.dropOwnSkinPicks([{ profileId, heroKey, remoteId }]);
      } else {
        // An earlier pick may already be loaded in game. Keep that look after closing.
        state.setOwnSkinPick({ profileId, heroKey, remoteId: worn });
      }
      await requestReception("change");
    },
  });
  if (!hero || mode === null) return null;
  const currentPick = picks.get(hero);
  const worn = loadedLook(hero, currentPick, loaded, overlayPicks);
  const concealRoll =
    hideWornSkin && worn === undefined && currentPick === undefined;
  const state = wardrobeHeroState(
    skinIds,
    group?.activeSkins.map((mod) => mod.remoteId) ?? [],
    sources.data ?? undefined,
    currentPick,
    worn,
  );
  const status = wardrobePickStatus({
    mode,
    hero,
    applying: pick.isPending && pick.variables?.hero === hero,
    putOn,
    pending: state.pending,
    live: state.live,
    hotSwapStatus,
  });
  const waitsForClose =
    status !== null && pickWaitsForClose(status, hotSwapStatus);
  const timing = pendingPickTiming(status, waitsForClose);
  const mods = new Map(skins.map((mod) => [mod.remoteId, mod]));
  const name = (id: string | null) => {
    if (id === null) return t("skins.default");
    const mod = mods.get(id);
    return mod && visible.has(id) ? mod.name : t("wardrobe.hiddenSkin");
  };
  const cards = state.cards.flatMap<{
    card: WardrobeCard;
    mod: LocalMod | null;
  }>((original) => {
    const card = concealRoll
      ? { ...original, now: false, selected: false }
      : original;
    if (card.remoteId === null) return [{ card, mod: null }];
    const mod = mods.get(card.remoteId);
    return mod && visible.has(card.remoteId) ? [{ card, mod }] : [];
  });
  const busy = disabled || pick.isPending || undo.isPending;
  const choose = (remoteId: string | null) => {
    if (mode === "view" || busy || !sources.data || sources.isError) return;
    if (
      !cards.some(
        ({ card }) =>
          card.remoteId === remoteId && card.availability === "ready",
      )
    )
      return;
    pick.mutate({ hero, remoteId, mode });
  };
  return {
    pause:
      hotSwapStatus?.kind === "paused"
        ? PAUSED_PICK[hotSwapStatus.reason]
        : null,
    concealRoll,
    hero,
    mode,
    cards,
    sources,
    launchOnly,
    timing,
    status,
    waitsForClose,
    busy,
    choose,
    pickedHeroes,
    wornName: state.cards
      .filter((card) => card.now)
      .map((card) => name(card.remoteId))
      .join(", "),
    selected: cards.find(({ card }) => card.selected)?.mod ?? null,
    wearsSkin: state.cards.some(
      (card) => card.selected && card.remoteId !== null,
    ),
    hasSkins:
      cards.length > 1 ||
      state.cards.some((card) => card.now && card.remoteId !== null),
    pendingName:
      state.pending && currentPick !== undefined ? name(currentPick) : null,
    undo:
      mode === "nextMatch" && state.pending && currentPick !== undefined
        ? () => undo.mutate({ heroKey: hero, remoteId: currentPick, worn })
        : null,
    loadedSkin: (key: string) =>
      loadedLook(key, picks.get(key), loaded, overlayPicks),
  };
};
