import type { DesktopUpdatesService } from "../../services/desktop-updates";

export const getDesktopVersion = async (updates: DesktopUpdatesService) => {
  try {
    const { version } = await updates.getManifest("stable", "latest.json");
    return { version: version.replace(/^v/, "") };
  } catch {
    return { version: "unknown" };
  }
};
