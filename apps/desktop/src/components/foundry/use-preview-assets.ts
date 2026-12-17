import { useQuery } from "@tanstack/react-query";
import { getHeroAbilities } from "@/lib/deadlock-api";
import {
  decodePreviewAnimation,
  decodePreviewCloth,
  listPreviewAnimations,
  type PreviewSource,
} from "@/lib/preview-animation";
import { cachedFetch, STATS_TTL } from "@/lib/stats/cache";

const REST_POSE = "rest";

const HERO_ABILITIES_KEY = "assets:hero-abilities";

/**
 * The cloth, animation list and current animation for a preview model. A
 * warmup mounting this with no selection keeps the same entries the preview
 * will read, since they are dropped as soon as nothing observes them.
 */
export const usePreviewAssets = (
  source: PreviewSource,
  selectedId: string | null,
) => {
  const animatable = source.entryPath.endsWith(".vmdl_c");
  const modelAssetQuery = {
    enabled: animatable,
    staleTime: 60_000,
    gcTime: 0,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  };
  const cloth = useQuery({
    ...modelAssetQuery,
    queryKey: ["preview-cloth", source.filePath, source.entryPath],
    queryFn: () => decodePreviewCloth(source),
  });
  const heroAbilities = useQuery({
    queryKey: ["stats", HERO_ABILITIES_KEY],
    queryFn: () =>
      cachedFetch(HERO_ABILITIES_KEY, STATS_TTL.assets, getHeroAbilities),
    staleTime: STATS_TTL.assets,
    retry: 1,
    meta: { skipGlobalErrorHandler: true },
  });
  // The hero whose model folder holds this model; the longest folder wins so
  // `nano/nano_v2/` beats `nano/`.
  const hero = (heroAbilities.data?.data ?? [])
    .filter((set) => source.entryPath.startsWith(set.modelDirectory))
    .sort((a, b) => b.modelDirectory.length - a.modelDirectory.length)[0];
  const abilityNames = hero?.abilities.map((ability) => ability.name) ?? [];
  const choices = useQuery({
    ...modelAssetQuery,
    queryKey: [
      "preview-clips",
      source.filePath,
      source.entryPath,
      ...abilityNames,
    ],
    queryFn: () => listPreviewAnimations(source, abilityNames),
    // The names find clips not prefixed `ability_`; wait for them.
    enabled: animatable && !heroAbilities.isPending,
  });
  const actions = choices.data ?? [];
  // Until something is picked, play the first action (an idle) on its own.
  const action =
    selectedId === REST_POSE
      ? null
      : (actions.find((candidate) => candidate.id === selectedId) ??
        actions[0] ??
        null);
  const animation = useQuery({
    queryKey: [
      "preview-animation",
      source.filePath,
      source.entryPath,
      ...(action?.clips ?? []),
    ],
    queryFn: () => decodePreviewAnimation(source, action?.clips ?? []),
    enabled: action !== null,
    // Keep the previous move on screen while the next one decodes.
    placeholderData: (previous) => previous,
    staleTime: 60_000,
    gcTime: 30_000,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });
  // Settled once the first pose is decided: an animation to play, none to
  // play, or a failure that leaves the model at rest.
  const animationSettled =
    !animatable ||
    choices.isError ||
    (choices.isSuccess &&
      (action === null || !!animation.data || animation.isError));
  return {
    animatable,
    cloth,
    heroAbilities,
    hero,
    choices,
    actions,
    action,
    animation,
    animationSettled,
  };
};
