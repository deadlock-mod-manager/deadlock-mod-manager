import { create } from "zustand";

type WardrobeDialogState = {
  open: boolean;
  /** The control that opened the dialog gets focus back when it closes. */
  opener: HTMLElement | null;
  /** The hero shown first; null opens on the first hero with skins. */
  hero: string | null;
  show: (opener?: HTMLElement, hero?: string) => void;
  hide: () => void;
};

/** The one wardrobe, opened from Squads, the Live tab or a keybind. */
export const useWardrobeDialog = create<WardrobeDialogState>()((set) => ({
  open: false,
  opener: null,
  hero: null,
  show: (opener, hero) =>
    set((state) =>
      state.open
        ? {}
        : { open: true, opener: opener ?? null, hero: hero ?? null },
    ),
  hide: () => set({ open: false }),
}));
