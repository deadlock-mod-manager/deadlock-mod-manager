import { BatchUpdateDialog } from "@/components/my-mods/batch-update-dialog";
import { remainingUpdateTargets } from "@/lib/mods/batch-update-failures";
import { useBatchUpdateReview } from "@/lib/mods/batch-update-review";

/** Reopens a run that ended after its own dialog or page was closed. */
export const BatchUpdateReviewDialog = () => {
  const { review, reviewId, open, setOpen } = useBatchUpdateReview();
  if (!review) return null;

  return (
    <BatchUpdateDialog
      isSingleMod={review.targets.length === 1}
      key={reviewId}
      onOpenChange={setOpen}
      open={open}
      review={review}
      updates={remainingUpdateTargets(review.targets, review.result)}
    />
  );
};
