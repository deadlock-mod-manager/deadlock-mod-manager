import { useState } from "react";
import { isSquadsHud } from "@/lib/constants";
import { useExperimentalFeature } from "@/hooks/use-experimental-feature";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { type State, usePersistedStore } from "@/lib/store";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";

const needsSkinWork = (state: State): boolean =>
  nextMatchSkinsOn(state) ||
  state.friendSkinRecords.length > 0 ||
  state.ownSkinPicks.length > 0 ||
  state.localMods.some(isSquadsHud) ||
  Object.values(state.profiles).some((profile) =>
    profile.mods.some(isSquadsHud),
  );

const alwaysNeeded = () => true;

// Keep each runtime mounted once used so it can finish cleanup, including remote unpublishing.
export const useSkinRuntimes = () => {
  const [hadSquads, setHadSquads] = useState(false);
  const [hadSkins, setHadSkins] = useState(false);
  const squads = useExperimentalFeature("squads") || hadSquads;
  const pending = usePersistedStore(hadSkins ? alwaysNeeded : needsSkinWork);
  // The first closed-game pick needs a registered cycle before it writes to the store.
  const open = useWardrobeDialog((state) => state.open);
  const skins = squads || pending || open;
  if (squads && !hadSquads) setHadSquads(true);
  if (skins && !hadSkins) setHadSkins(true);
  return { skins, squads };
};
