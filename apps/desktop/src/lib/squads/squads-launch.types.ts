import type { LaunchStep } from "@/lib/launch-progress";

export type SquadSkinsOutcome =
  | { kind: "placed"; count: number }
  | { kind: "none" }
  | { kind: "skipped" };

/** What Squads adds to one launch, in the order the launch calls it. */
export type SquadsLaunchRun = {
  /** The checklist steps Squads adds before the launch's own steps. */
  steps: LaunchStep[];
  /** Lets a swap or restore in flight finish; before the randomizer rolls. */
  settle: () => Promise<void>;
  /** Skins a friend put on in the active profile, which a roll leaves alone. */
  lockedForRoll: () => ReadonlySet<string>;
  /**
   * Puts friends' skins on and offers the ones not downloaded yet, after the
   * randomizer. False when the player cancelled.
   */
  receive: (nextSteps: LaunchStep[]) => Promise<boolean>;
  /** Puts the icon HUD in or out once every other mod is decided. */
  prepare: (profileFolder: string | null) => Promise<void>;
  /**
   * Right before the game starts, after every other launch step. False when
   * the launch was cancelled meanwhile.
   */
  beforeStart: () => Promise<boolean>;
};
