import useAbout from "@/hooks/use-about";
import { useFeatureFlags } from "@/hooks/use-feature-flags";
import { isNightlyBuildVersion } from "@/lib/app-version-display";
import { readStringFlag } from "@/lib/theme-release";

/**
 * The `nightly-advisory` flag names the stable version nightly users should
 * go back to. An empty value lifts the advisory; a new value shows it again
 * to users who dismissed the previous one.
 */
export const useRecommendedStableVersion = (): string | undefined => {
  const { version } = useAbout();
  const { data: flags = [] } = useFeatureFlags();
  if (!version || !isNightlyBuildVersion(version)) return undefined;
  return readStringFlag(flags, "nightly-advisory") || undefined;
};
