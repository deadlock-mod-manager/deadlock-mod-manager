import type { SquadsHudCheck } from "@/types/generated/SquadsHudCheck";

/**
 * What a launch does to the Squads icon HUD in the active profile: remove it
 * from the library, disable it, add it to the library, enable it.
 */
type SquadsHudStep = "remove" | "disable" | "add" | "enable";

export type SquadsHudPlan = {
  steps: SquadsHudStep[];
  /** Why the HUD stays out of this launch when it is wanted. */
  notice: "outdated" | "unchecked" | null;
};

/**
 * The icon HUD loads while it is wanted (next-match skins on, the icon HUD
 * setting on), and only over the game layout it was built from. A failed
 * check (`check` null) keeps it out too. `enabledInProfile` comes from the
 * profile's manifest.
 */
export const planSquadsHud = ({
  wanted,
  check,
  inLibrary,
  enabledInProfile,
}: {
  wanted: boolean;
  check: SquadsHudCheck | null;
  inLibrary: boolean;
  enabledInProfile: boolean;
}): SquadsHudPlan => {
  if (!wanted) {
    return { steps: inLibrary ? ["remove"] : [], notice: null };
  }
  if (check?.base !== "current") {
    return {
      steps: enabledInProfile ? ["disable"] : [],
      notice: check?.base === "changed" ? "outdated" : "unchecked",
    };
  }
  if (!inLibrary) return { steps: ["add", "enable"], notice: null };
  // An app update ships a rebuilt pak; the library still holds the old one.
  if (!check.libraryCopyCurrent) {
    return { steps: ["remove", "add", "enable"], notice: null };
  }
  return { steps: enabledInProfile ? [] : ["enable"], notice: null };
};

/**
 * `order` with `id` moved to the end, where it loads last and loses every
 * file it shares. Null when it is already last or not loaded at all.
 */
export const withLast = (order: string[], id: string): string[] | null =>
  !order.includes(id) || order.at(-1) === id
    ? null
    : [...order.filter((other) => other !== id), id];
