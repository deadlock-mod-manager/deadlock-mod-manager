import { DesktopUpdatesService } from "../services/desktop-updates";
import { GitHubReleasesService } from "../services/github-releases";
import { logger } from "./logger";

export const desktopUpdates = new DesktopUpdatesService(
  logger.child().withContext({ service: "desktop-updates" }),
  GitHubReleasesService.getInstance(),
);
