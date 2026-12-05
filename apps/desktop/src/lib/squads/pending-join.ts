import { create } from "zustand";

/** `confirmed` is false for a link opened from outside the app until the user agrees to use its server. */
export type PendingJoin = { origin: string; code: string; confirmed: boolean };

/** The invite waiting to be used. Never persisted: the code lets anyone in. */
export const usePendingJoin = create<{ pending: PendingJoin | null }>()(() => ({
  pending: null,
}));

export const setPendingJoin = (pending: PendingJoin | null): void =>
  usePendingJoin.setState({ pending });
