import i18n from "@/lib/i18n";

/** A button on a progress toast that closes it while the work goes on. */
export const hideToastAction = (onHide: () => void) => ({
  label: i18n.t("toasts.hide"),
  onClick: onHide,
});
