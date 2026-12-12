import { create } from "zustand";
import type { SuggestableMod } from "./suggest-targets";

type SuggestDialogMod = SuggestableMod & { name: string };

type SuggestToSquadDialogState = {
  /** Kept after closing, so the dialog animates out with its content. */
  mod: SuggestDialogMod | null;
  isOpen: boolean;
  open: (mod: SuggestDialogMod) => void;
  close: () => void;
};

/** The one suggest-to-squad dialog, opened from any mod's context menu. */
export const useSuggestToSquadDialog = create<SuggestToSquadDialogState>()(
  (set) => ({
    mod: null,
    isOpen: false,
    open: (mod) => set({ mod, isOpen: true }),
    close: () => set({ isOpen: false }),
  }),
);
