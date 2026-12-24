import type { PresenceSetup } from "@deadlock-mods/deadlock-discord-presence";
import { useState } from "react";
import { DEFAULT_PRESENCE_SETUP } from "@/lib/game-presence/constants";
import { findPresenceSetup } from "@/lib/game-presence/setup";
import { usePersistedStore } from "@/lib/store";

export const usePresenceDraft = () => {
  const activeId = usePersistedStore((s) => s.activeGamePresencePresetId);
  const saved = usePersistedStore((s) =>
    findPresenceSetup(s.gamePresencePresets, s.activeGamePresencePresetId),
  );
  const updatePreset = usePersistedStore((s) => s.updateGamePresencePreset);
  const addPreset = usePersistedStore((s) => s.addGamePresencePreset);
  const activate = usePersistedStore((s) => s.setActiveGamePresencePreset);
  const [draft, setDraft] = useState<PresenceSetup | null>(null);

  const setup = draft ?? saved;
  const discard = () => setDraft(null);

  return {
    activeId,
    setup,
    isEdited: draft !== null && JSON.stringify(draft) !== JSON.stringify(saved),
    setSetup: setDraft,
    discard,
    reset: () => setDraft(DEFAULT_PRESENCE_SETUP),
    saveTo: (id: string) => {
      updatePreset(id, { setup });
      discard();
    },
    saveAsNew: (name: string) => {
      activate(addPreset(name, setup));
      discard();
    },
    switchTo: (id: string | null) => {
      activate(id);
      discard();
    },
  };
};

export type PresenceDraft = ReturnType<typeof usePresenceDraft>;
