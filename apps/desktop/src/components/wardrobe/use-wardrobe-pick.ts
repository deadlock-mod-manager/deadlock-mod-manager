import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useHotSwapStatus } from "@/lib/squads/hot-swap";
import { heroActiveSkins } from "@/lib/squads/hero-active-skins";
import { requestReception } from "@/lib/squads/reception";
import {
  type PickStatus,
  pickApplyProblem,
  pickNowOutcome,
  pickToastId,
  type WardrobeMode,
} from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";
import { isGameRunning } from "@/lib/tauri-commands";
import type { ProfileId } from "@/types/profiles";
import { pickStatusText } from "./wardrobe-pick-status";

type HeroPick = { hero: string; remoteId: string | null; mode: WardrobeMode };

const wornSkinIds = (hero: string) =>
  heroActiveSkins(usePersistedStore.getState().localMods)
    .get(hero)
    ?.map((mod) => mod.remoteId) ?? [];

/** Saves a hero's pick and, with the game closed, puts it on at once. */
export const useWardrobePick = (profileId: ProfileId) => {
  const { t } = useTranslation();
  const setOwnSkinPick = usePersistedStore((state) => state.setOwnSkinPick);
  // How the last pick made with the game closed went; it is not pending after.
  const [putOn, setPutOn] = useState<{
    hero: string;
    status: PickStatus;
  } | null>(null);

  const pick = useMutation({
    // With the game closed, the cycle puts the pick on as at game close.
    mutationFn: async ({
      hero: heroKey,
      remoteId,
      mode: pickMode,
    }: HeroPick): Promise<PickStatus | null> => {
      const saved = { profileId, heroKey, remoteId };
      if (pickMode === "view") return null;
      if (pickMode === "nextMatch") {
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

  return { pick, putOn };
};
