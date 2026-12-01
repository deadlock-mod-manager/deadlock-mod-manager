import { create } from "zustand";
import type { SquadsOverlayRefusal } from "@/types/generated/SquadsOverlayRefusal";
import type { SkipReason } from "./reconcile.types";

export const MAX_SQUAD_ACTIVITY = 20;

type SquadActivityKind =
  | "placed"
  | "restored"
  | "proposed"
  | "skipped"
  | "failed"
  | "deferred"
  | "hotSwapApplied"
  | "hotSwapNeedsDownload"
  | "hotSwapSkinWaits"
  | "hotSwapRefused";

export type SquadActivityEvent = {
  id: number;
  at: number;
  kind: SquadActivityKind;
  heroKey: string;
  /** The friend the skin belongs to; null when the event is about the user's own skin. */
  memberName: string | null;
  reason: SkipReason | SquadsOverlayRefusal["kind"] | null;
  /** An event whose key is already listed is not added again. */
  key: string | null;
};

type SquadActivityInput = Pick<SquadActivityEvent, "kind" | "heroKey"> &
  Partial<Pick<SquadActivityEvent, "memberName" | "reason" | "key">>;

type SquadActivityState = {
  /** Newest first. */
  events: SquadActivityEvent[];
  /** A reception cycle is running. */
  syncing: boolean;
  /** The latest cycle stopped before it could finish, as when the server was out of reach. */
  cycleFailed: boolean;
  record: (input: SquadActivityInput) => void;
  setSyncing: (syncing: boolean) => void;
  setCycleFailed: (failed: boolean) => void;
};

let lastId = 0;

export const useSquadActivity = create<SquadActivityState>()((set) => ({
  events: [],
  syncing: false,
  cycleFailed: false,
  record: ({ kind, heroKey, memberName, reason, key }) =>
    set(({ events }) => {
      if (key && events.some((event) => event.key === key)) return {};
      const event: SquadActivityEvent = {
        id: ++lastId,
        at: Date.now(),
        kind,
        heroKey,
        memberName: memberName ?? null,
        reason: reason ?? null,
        key: key ?? null,
      };
      return { events: [event, ...events].slice(0, MAX_SQUAD_ACTIVITY) };
    }),
  setSyncing: (syncing) => set({ syncing }),
  setCycleFailed: (cycleFailed) => set({ cycleFailed }),
}));

export const latestActivityId = (): number =>
  useSquadActivity.getState().events[0]?.id ?? 0;

export const placedSince = (activityId: number): number =>
  useSquadActivity
    .getState()
    .events.filter((event) => event.id > activityId && event.kind === "placed")
    .length;
