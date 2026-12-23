import { useShallow } from "zustand/react/shallow";
import { usePersistedStore } from "@/lib/store";

export const usePresenceFacts = () =>
  usePersistedStore(
    useShallow((state) => ({
      hidePartySize: state.gamePresenceHidePartySize,
      modCount: state.getEnabledModsCount(),
      profileName: state.getActiveProfile()?.name ?? "",
    })),
  );
