import { announcementsRouter } from "./announcements";
import { authRouter } from "./auth";
import { crosshairsRouter } from "./crosshairs";
import { dashboardRouter } from "./dashboard";
import { featureFlagsRouter } from "./feature-flags";
import { fileserversRouter } from "./fileservers";
import { hostedSourcesRouter } from "./hosted-sources";
import { kvRouter } from "./kv";
import { modAuthorsRouter } from "./mod-authors";
import { modsRouter } from "./mods";
import { perfCatalogRouter } from "./perf-catalog";
import { policyRouter } from "./policy";
import { profileBackupsRouter } from "./profile-backups";
import { profilesRouter } from "./profiles";
import { reportsRouter } from "./reports";
import { serversRouter } from "./servers";
import { sourceDirectoryRouter } from "./source-directory";
import { vpkRouter } from "./vpk";

export const v2Router = {
  ...announcementsRouter,
  ...authRouter,
  ...crosshairsRouter,
  ...dashboardRouter,
  ...fileserversRouter,
  ...hostedSourcesRouter,
  ...kvRouter,
  ...modAuthorsRouter,
  ...modsRouter,
  ...perfCatalogRouter,
  ...policyRouter,
  ...vpkRouter,
  ...profilesRouter,
  ...profileBackupsRouter,
  ...reportsRouter,
  ...serversRouter,
  ...sourceDirectoryRouter,
  ...featureFlagsRouter,
};
