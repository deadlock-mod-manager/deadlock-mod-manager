import { create } from "zustand";

/** Offers the user was asked about and has not closed the question for, by proposal id. */
export const useAskedOffers = create<{ ids: ReadonlySet<string> }>()(() => ({
  ids: new Set(),
}));

export const askAboutOffers = (ids: readonly string[]): void => {
  if (ids.length === 0) return;
  useAskedOffers.setState((state) => ({
    ids: new Set([...state.ids, ...ids]),
  }));
};

export const stopAskingAbout = (ids: readonly string[]): void =>
  useAskedOffers.setState((state) => ({
    ids: new Set([...state.ids].filter((id) => !ids.includes(id))),
  }));
