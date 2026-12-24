import type {
  PresencePhaseKey,
  PresencePhaseSettings,
  PresencePhases,
  PresenceSetup,
} from "@deadlock-mods/deadlock-discord-presence";

export const PRESENCE_PHASE_KEYS = [
  "mainMenu",
  "soloHideout",
  "partyHideout",
  "inQueue",
  "soloMatch",
  "partyMatch",
  "postMatch",
  "spectating",
] as const satisfies readonly PresencePhaseKey[];

export const LOGO_IMAGE_KEY = "deadlock_logo";

export const EMPTY_PHASE_SETTINGS: PresencePhaseSettings = {
  details: "",
  state: "",
  largeImage: { source: "default" },
  largeText: "",
  smallImage: { source: "default" },
  smallText: "",
};

export const EMPTY_PHASES: PresencePhases = {
  mainMenu: EMPTY_PHASE_SETTINGS,
  soloHideout: EMPTY_PHASE_SETTINGS,
  partyHideout: EMPTY_PHASE_SETTINGS,
  inQueue: EMPTY_PHASE_SETTINGS,
  soloMatch: EMPTY_PHASE_SETTINGS,
  partyMatch: EMPTY_PHASE_SETTINGS,
  postMatch: EMPTY_PHASE_SETTINGS,
  spectating: EMPTY_PHASE_SETTINGS,
};

export const DEFAULT_PRESENCE_SETUP: PresenceSetup = {
  phases: EMPTY_PHASES,
  heroOverrides: {},
  buttons: [],
  memberListText: "name",
};

/** Discord's limits. The Rust builder drops anything outside them. */
const MAX_PRESENCE_TEXT = 128;
export const MAX_PRESENCE_BUTTONS = 2;
export const MAX_BUTTON_LABEL = 32;
export const MAX_BUTTON_LINK = 512;
export const MAX_IMAGE_LINK = 300;

export const MAX_PRESET_NAME = 60;

/** Placeholders and random choices are written out longer than what they show. */
export const MAX_TEMPLATE_LENGTH = MAX_PRESENCE_TEXT * 4;

export const PRESENCE_PLACEHOLDERS = [
  { key: "hero", token: "{hero}" },
  { key: "heroPresence", token: "{heroPresence}" },
  { key: "mode", token: "{mode}" },
  { key: "partySize", token: "{partySize}" },
  { key: "partyMax", token: "{partyMax}" },
  { key: "modCount", token: "{modCount}" },
  { key: "profile", token: "{profile}" },
  { key: "random", token: "{random:A|B}" },
] as const;
