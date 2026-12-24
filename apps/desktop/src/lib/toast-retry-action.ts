import type { MouseEvent } from "react";

/** A click would close the toast, but the retried work goes on in it. */
export const toastRetryAction = (label: string, retry: () => void) => ({
  label,
  onClick: (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    retry();
  },
});
