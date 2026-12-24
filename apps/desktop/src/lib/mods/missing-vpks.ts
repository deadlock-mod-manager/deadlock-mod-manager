import { toast } from "@deadlock-mods/ui/components/sonner";
import i18next, { t } from "i18next";

/** Raised by the backend after a burst of VPK changes under the addons roots. */
export const ADDONS_CHANGED_EVENT = "addons-vpks-changed";

const MAX_LISTED_NAMES = 3;

const listNames = (names: readonly string[]): string => {
  const hidden = names.length - MAX_LISTED_NAMES;
  const items =
    hidden > 0
      ? [
          ...names.slice(0, MAX_LISTED_NAMES),
          t("launchHealth.changes.andMore", { count: hidden }),
        ]
      : names;
  return new Intl.ListFormat(i18next.language, {
    style: "long",
    type: "conjunction",
  }).format(items);
};

/** Tell the user which mods left the library because their files were deleted. */
export const notifyRemovedMods = (names: readonly string[]): void => {
  if (names.length === 0) return;
  toast.warning(
    t("warnings.removedMissingMods", {
      count: names.length,
      names: listNames(names),
    }),
    { duration: Number.POSITIVE_INFINITY },
  );
};
