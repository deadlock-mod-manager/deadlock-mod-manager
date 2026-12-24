import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { useFoundry } from "./foundry-context";

const MESSAGE_KEYS = {
  replace: "foundry.editor.replaceFailed",
  revert: "foundry.editor.revertFailed",
  remove: "foundry.paint.removeFailed",
  adjust: "foundry.sounds.adjustFailed",
} as const;

/** Says that the last edit of an entry failed, when it was one of `actions`. */
export const FoundryFailedEdit = ({
  entryPath,
  actions,
  className,
}: {
  entryPath: string;
  actions: readonly (keyof typeof MESSAGE_KEYS)[];
  className?: string;
}) => {
  const { t } = useTranslation();
  const { failedEdit } = useFoundry();
  if (
    failedEdit === null ||
    failedEdit.action === "paint" ||
    failedEdit.entryPath !== entryPath ||
    !actions.includes(failedEdit.action)
  ) {
    return null;
  }
  return (
    <InlineMessage
      className={className ?? "text-xs"}
      title={t(MESSAGE_KEYS[failedEdit.action])}
    />
  );
};
