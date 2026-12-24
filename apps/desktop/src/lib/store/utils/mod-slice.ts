import type { LocalMod } from "@/types/mods";
import type { ProfileId } from "@/types/profiles";
import type { State } from "..";

export type ModSliceState = Pick<
  State,
  "localMods" | "profiles" | "activeProfileId"
>;

export const applyToModsAndActiveProfile = (
  state: ModSliceState,
  updateMods: (mods: LocalMod[]) => LocalMod[],
) => {
  const activeProfile = state.profiles[state.activeProfileId];

  return {
    localMods: updateMods(state.localMods),
    profiles: activeProfile
      ? {
          ...state.profiles,
          [state.activeProfileId]: {
            ...activeProfile,
            mods: updateMods(activeProfile.mods),
          },
        }
      : state.profiles,
  };
};

export const applyToModsInProfile = (
  state: ModSliceState,
  profileId: ProfileId,
  updateMods: (mods: LocalMod[]) => LocalMod[],
) => {
  const profile = state.profiles[profileId];

  if (!profile) {
    return {
      localMods: state.localMods,
      profiles: state.profiles,
    };
  }

  const profileMods = updateMods(profile.mods);

  return {
    localMods:
      state.activeProfileId === profileId ? profileMods : state.localMods,
    profiles: {
      ...state.profiles,
      [profileId]: {
        ...profile,
        mods: profileMods,
      },
    },
  };
};

export const applyToModsAndAllProfiles = (
  state: ModSliceState,
  updateMods: (mods: LocalMod[]) => LocalMod[],
) => {
  const localMods = updateMods(state.localMods);
  let profilesChanged = false;
  const nextEntries: [string, State["profiles"][ProfileId]][] = [];

  for (const [profileId, profile] of Object.entries(state.profiles)) {
    const nextMods = updateMods(profile.mods);
    if (nextMods !== profile.mods) {
      profilesChanged = true;
      nextEntries.push([profileId, { ...profile, mods: nextMods }]);
    } else {
      nextEntries.push([profileId, profile]);
    }
  }

  return {
    localMods,
    profiles: profilesChanged
      ? Object.fromEntries(nextEntries)
      : state.profiles,
  };
};
