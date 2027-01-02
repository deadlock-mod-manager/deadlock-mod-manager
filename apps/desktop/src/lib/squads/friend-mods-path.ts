export const friendModsPath = (userId: string): string =>
  `/friends/${encodeURIComponent(userId)}/mods`;
