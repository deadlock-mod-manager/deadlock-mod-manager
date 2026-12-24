import { create } from "zustand";
import type { BatchUpdateReview } from "@/types/batch-update";

interface BatchUpdateReviewState {
  review: BatchUpdateReview | null;
  /** Tells one review from the next, so each starts with a fresh dialog. */
  reviewId: number;
  open: boolean;
  show: (review: BatchUpdateReview) => void;
  setOpen: (open: boolean) => void;
}

export const useBatchUpdateReview = create<BatchUpdateReviewState>()((set) => ({
  review: null,
  reviewId: 0,
  open: false,
  show: (review) =>
    set((state) => ({ review, reviewId: state.reviewId + 1, open: true })),
  setOpen: (open) => set({ open }),
}));
