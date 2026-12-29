import { useQuitAfterGame } from "@/hooks/use-quit-after-game";
import { useSilentLaunch } from "@/hooks/use-silent-launch";

export const SilentLaunchRenderer = () => {
  useSilentLaunch();
  useQuitAfterGame();
  return null;
};
