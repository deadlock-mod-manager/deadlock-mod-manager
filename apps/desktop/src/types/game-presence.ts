import type {
  PresencePhaseKey,
  PresenceSetup,
} from "@deadlock-mods/deadlock-discord-presence";

export interface GamePresencePreset {
  id: string;
  name: string;
  setup: PresenceSetup;
}

export type PresenceImageSlot = "large" | "small";

export type PresencePart =
  | { kind: "text"; field: "details" | "state" }
  | { kind: "image"; slot: PresenceImageSlot }
  | { kind: "button"; index: number }
  | { kind: "memberList" };

/** Which settings an edit goes to: one phase, for every hero or just one. */
export interface PresenceScope {
  phase: PresencePhaseKey;
  heroCodename: string | null;
}
