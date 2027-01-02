import { lazy } from "react";

const loadModPages = () => import("./pages/mod-pages");
const loadMod = () => import("./pages/mod");

export const Author = lazy(() => import("./pages/author"));
export const Collection = lazy(() => import("./pages/collection"));
export const Contributors = lazy(() => import("./pages/contributors"));
export const Crosshairs = lazy(() => import("./pages/crosshairs"));
export const CustomSettings = lazy(() => import("./pages/settings"));
export const Debug = lazy(() => import("./pages/debug"));
export const DebugViewer = lazy(async () => ({
  default: (await import("./pages/debug-viewer")).DebugViewer,
}));
export const Downloads = lazy(() => import("./pages/downloads"));
export const Experimental = lazy(() => import("./pages/experimental"));
export const ExternalPluginPage = lazy(() => import("./pages/external-plugin"));
export const FriendMods = lazy(() => import("./pages/friend-mods"));
export const GetMaps = lazy(async () => ({
  default: (await import("./pages/mods")).GetMaps,
}));
export const ManagePlugins = lazy(() => import("./pages/plugins-manage"));
export const Mod = lazy(loadMod);
export const Modding = lazy(() => import("./pages/modding"));
export const ModPages = lazy(async () => ({
  default: (await loadModPages()).ModPages,
}));
export const ModSources = lazy(() => import("./pages/sources"));
export const Performance = lazy(() => import("./pages/performance"));
export const PluginEntry = lazy(() => import("./pages/plugin"));
export const ServerPicker = lazy(() => import("./pages/server-picker"));
export const Servers = lazy(() => import("./pages/servers"));
export const Skins = lazy(() => import("./pages/skins"));
export const SourcePage = lazy(() => import("./pages/source"));
export const Squads = lazy(() => import("./pages/squads"));
export const Stats = lazy(() => import("./pages/stats"));
export const StatsMatch = lazy(() => import("./pages/stats-match"));

/** Loads the pages most visits open next, once the first one is on screen. */
export const preloadCommonPages = (): void => {
  requestIdleCallback(() => {
    for (const load of [loadModPages, loadMod]) {
      // A failed preload is retried, and reported, when the page is opened.
      load().catch(() => undefined);
    }
  });
};
