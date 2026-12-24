/** How turning a mod on or off, or deleting it, ended. */
export type ModChangeOutcome =
  | { kind: "done" }
  /** The user declined a prompt or closed the file selector. */
  | { kind: "cancelled" }
  | { kind: "failed"; reason?: string };

export interface ModChangeOptions {
  /** Gets how the change ended, once, and no toast shows. */
  onOutcome?: (outcome: ModChangeOutcome) => void;
}
