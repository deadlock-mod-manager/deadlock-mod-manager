import { create } from "zustand";

type WardrobeDialogState = {
  open: boolean;
  /** The control that opened the dialog gets focus back when it closes. */
  opener: HTMLElement | null;
  /** Only the requested hero is shown. */
  hero: string | null;
  show: (opener: HTMLElement | undefined, hero: string) => void;
  hide: () => void;
};

/** A quick pick for one hero without leaving the current page. */
export const useWardrobeDialog = create<WardrobeDialogState>()((set) => ({
  open: false,
  opener: null,
  hero: null,
  show: (opener, hero) =>
    set((state) =>
      state.open ? {} : { open: true, opener: opener ?? null, hero },
    ),
  hide: () => set({ open: false, hero: null }),
}));
