import type { GameActivity } from "@deadlock-mods/shared";
import type { GameActivitySnapshot } from "@/lib/tauri-commands";

export const GAME_STATUS_HEARTBEAT_MS = 60_000;
/** Phases can change several times in a few seconds (hideout, queue, match); only the last one is sent. */
export const GAME_STATUS_DEBOUNCE_MS = 2_000;

export type SentGameStatus = {
  origin: string;
  inGame: boolean;
  activity: GameActivity | null;
  at: number;
};

export type ShouldSendGameStatusInput = {
  syncServerUrl: string | null;
  showWhenInGame: boolean;
  /** Signed in to `syncServerUrl`. */
  signedIn: boolean;
  gameRunning: boolean;
  /** Null when the game does not report it. */
  activity: GameActivity | null;
  lastSent: SentGameStatus | null;
  now: number;
};

export type GameStatusPlan = {
  send: {
    origin: string;
    inGame: boolean;
    activity: GameActivity | null;
  } | null;
  /** An origin still showing the user in game that they no longer publish to. */
  clear: string | null;
};

export const knownActivity = ({
  phase,
  heroKey,
}: GameActivitySnapshot): GameActivity | null => {
  if (phase === "notRunning" || phase === "unknown") return null;
  return phase === "match" && heroKey ? { phase, heroKey } : { phase };
};

const sameActivity = (a: GameActivity | null, b: GameActivity | null) =>
  a?.phase === b?.phase && (a?.heroKey ?? null) === (b?.heroKey ?? null);

export const shouldSendGameStatus = ({
  syncServerUrl,
  showWhenInGame,
  signedIn,
  gameRunning,
  activity,
  lastSent,
  now,
}: ShouldSendGameStatusInput): GameStatusPlan => {
  const clear =
    lastSent?.inGame && lastSent.origin !== syncServerUrl
      ? lastSent.origin
      : null;
  if (syncServerUrl === null || !signedIn) return { send: null, clear };

  const inGame = showWhenInGame && gameRunning;
  const sentActivity = inGame ? activity : null;
  const known = lastSent?.origin === syncServerUrl ? lastSent : null;
  const changed =
    inGame !== (known?.inGame ?? false) ||
    !sameActivity(sentActivity, known?.activity ?? null);
  const stale =
    inGame && known !== null && now - known.at >= GAME_STATUS_HEARTBEAT_MS;
  return {
    send:
      changed || stale
        ? { origin: syncServerUrl, inGame, activity: sentActivity }
        : null,
    clear,
  };
};
