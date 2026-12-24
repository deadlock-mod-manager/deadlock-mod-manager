import type {
  PresencePhaseKey,
  PresencePhaseSettings,
  PresencePhases,
  PresenceSetup,
} from "@deadlock-mods/deadlock-discord-presence";
import type { GamePresencePreset, PresenceScope } from "@/types/game-presence";
import {
  DEFAULT_PRESENCE_SETUP,
  EMPTY_PHASE_SETTINGS,
  EMPTY_PHASES,
  MAX_BUTTON_LINK,
  MAX_IMAGE_LINK,
  PRESENCE_PHASE_KEYS,
} from "./constants";

export const findPresenceSetup = (
  presets: readonly GamePresencePreset[],
  activeId: string | null,
): PresenceSetup =>
  presets.find((preset) => preset.id === activeId)?.setup ??
  DEFAULT_PRESENCE_SETUP;

export const isPhaseCustomized = (settings: PresencePhaseSettings): boolean =>
  settings.details.trim() !== "" ||
  settings.state.trim() !== "" ||
  settings.largeText.trim() !== "" ||
  settings.smallText.trim() !== "" ||
  settings.largeImage.source !== "default" ||
  settings.smallImage.source !== "default";

const allPhases = (setup: PresenceSetup) => [
  { heroCodename: null, phases: setup.phases },
  ...Object.entries(setup.heroOverrides).flatMap(([heroCodename, phases]) =>
    phases ? [{ heroCodename, phases }] : [],
  ),
];

const phaseImages = (settings: PresencePhaseSettings) => [
  settings.largeImage,
  settings.smallImage,
];

export const customizedPhases = (
  setup: PresenceSetup,
): ReadonlySet<PresencePhaseKey> => {
  const layers = allPhases(setup);
  return new Set(
    PRESENCE_PHASE_KEYS.filter((key) =>
      layers.some(({ phases }) => isPhaseCustomized(phases[key])),
    ),
  );
};

export const scopedSettings = (
  setup: PresenceSetup,
  { phase, heroCodename }: PresenceScope,
): PresencePhaseSettings =>
  heroCodename === null
    ? setup.phases[phase]
    : (setup.heroOverrides[heroCodename]?.[phase] ?? EMPTY_PHASE_SETTINGS);

const withPhase = (
  phases: PresencePhases,
  phase: PresencePhaseKey,
  settings: PresencePhaseSettings,
): PresencePhases => ({ ...phases, [phase]: settings });

export const updateScopedSettings = (
  setup: PresenceSetup,
  scope: PresenceScope,
  changes: Partial<PresencePhaseSettings>,
): PresenceSetup => {
  const { phase, heroCodename } = scope;
  const settings = { ...scopedSettings(setup, scope), ...changes };
  if (heroCodename === null) {
    return { ...setup, phases: withPhase(setup.phases, phase, settings) };
  }

  const heroPhases = withPhase(
    setup.heroOverrides[heroCodename] ?? EMPTY_PHASES,
    phase,
    settings,
  );
  const heroOverrides = { ...setup.heroOverrides, [heroCodename]: heroPhases };
  if (!PRESENCE_PHASE_KEYS.some((key) => isPhaseCustomized(heroPhases[key]))) {
    delete heroOverrides[heroCodename];
  }
  return { ...setup, heroOverrides };
};

const isAllowedLink = (value: string, maxLength: number): boolean => {
  const link = value.trim();
  return link.length <= maxLength && /^https:\/\/\S+$/.test(link);
};

export const isImageLink = (value: string) =>
  isAllowedLink(value, MAX_IMAGE_LINK);

export const isButtonLink = (value: string) =>
  isAllowedLink(value, MAX_BUTTON_LINK);

export const presenceLinks = (setup: PresenceSetup) => {
  const images = allPhases(setup).flatMap(({ phases }) =>
    PRESENCE_PHASE_KEYS.flatMap((key) => phaseImages(phases[key])),
  );
  return {
    images: [
      ...new Set(
        images.flatMap((image) => (image.source === "link" ? [image.url] : [])),
      ),
    ],
    buttons: [...new Set(setup.buttons.map((button) => button.url))],
  };
};

type SetupProblem =
  | { kind: "button"; index: number }
  | ({ kind: "image" } & PresenceScope);

/** The first entry Discord would refuse, which is also what blocks saving. */
export const findSetupProblem = (setup: PresenceSetup): SetupProblem | null => {
  const index = setup.buttons.findIndex(
    ({ label, url }) => label.trim() === "" || !isButtonLink(url),
  );
  if (index !== -1) return { kind: "button", index };

  for (const { heroCodename, phases } of allPhases(setup)) {
    const phase = PRESENCE_PHASE_KEYS.find((key) =>
      phaseImages(phases[key]).some(
        (image) => image.source === "link" && !isImageLink(image.url),
      ),
    );
    if (phase) return { kind: "image", phase, heroCodename };
  }
  return null;
};
