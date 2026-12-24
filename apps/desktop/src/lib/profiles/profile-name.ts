import type { ModProfile, ProfileId } from "@/types/profiles";

export const isProfileNameTaken = (
  profiles: Record<ProfileId, ModProfile>,
  name: string,
  exceptId?: ProfileId,
) =>
  Object.values(profiles).some(
    (profile) =>
      profile.id !== exceptId &&
      profile.name.toLowerCase() === name.trim().toLowerCase(),
  );
