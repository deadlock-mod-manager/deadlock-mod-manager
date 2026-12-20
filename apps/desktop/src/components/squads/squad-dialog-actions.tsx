import { Button } from "@deadlock-mods/ui/components/button";
import type { ReactNode } from "react";
import {
  type SquadButtonSize,
  squadButtonVariants,
} from "./squad-button-variants";

type SquadDialogActionsProps = {
  size?: Extract<SquadButtonSize, "prompt" | "skin">;
  cancelLabel: string;
  onCancel: () => void;
  cancelDisabled?: boolean;
  actionLabel: string;
  actionIcon?: ReactNode;
  /** Danger tints the action red, for destructive answers. */
  tone?: "primary" | "danger";
  /** Omit for a submit button that belongs to the form named by `form`. */
  onAction?: () => void;
  form?: string;
  actionDisabled?: boolean;
};

/** The footer buttons of a Squads dialog: a ghost cancel and the action. */
export const SquadDialogActions = ({
  size = "prompt",
  cancelLabel,
  onCancel,
  cancelDisabled,
  actionLabel,
  actionIcon,
  tone = "primary",
  onAction,
  form,
  actionDisabled,
}: SquadDialogActionsProps) => (
  <>
    <Button
      className={squadButtonVariants({ size, variant: "ghost" })}
      disabled={cancelDisabled}
      onClick={onCancel}
      type='button'
      variant='ghost'>
      {cancelLabel}
    </Button>
    <Button
      className={squadButtonVariants({
        size,
        variant: tone === "danger" ? "danger" : "primary",
      })}
      disabled={actionDisabled}
      form={form}
      icon={actionIcon}
      onClick={onAction}
      type={onAction ? "button" : "submit"}>
      {actionLabel}
    </Button>
  </>
);
