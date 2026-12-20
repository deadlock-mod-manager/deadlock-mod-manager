import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { removeNextMatchSkins } from "@/lib/squads/hot-swap";
import { cleanUpSquadsHud } from "@/lib/squads/squads-hud-library";
import { usePersistedStore } from "@/lib/store";

/** Turning on waits for `NextMatchConfirmation`; turning off removes the temporary skins. */
export const useNextMatchToggle = () => {
  const enabled = usePersistedStore(nextMatchSkinsOn);
  const setEnabled = usePersistedStore((state) => state.setHotSwapEnabled);
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: async () => {
      await removeNextMatchSkins();
      await cleanUpSquadsHud();
    },
  });

  const setChecked = (checked: boolean) => {
    if (checked) {
      setConfirming(true);
      return;
    }
    setEnabled(false);
    remove.mutate();
  };

  return {
    enabled,
    removing: remove.isPending,
    setChecked,
    confirming,
    setConfirming,
  };
};
