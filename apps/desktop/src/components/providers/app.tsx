import { RuntimeError } from "@deadlock-mods/common/client-errors";
import { invoke } from "@tauri-apps/api/core";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { type NavigateOptions, useNavigate } from "react-router";
import { markLibraryReady } from "@/lib/library-ready";
import logger from "@/lib/logger";
import { notifyRemovedMods } from "@/lib/mods/missing-vpks";
import { usePersistedStore } from "@/lib/store";

type AppProviderProps = {
  children: React.ReactNode;
};

type AppProviderState = {
  navigate: (path: `/${string}`, options?: NavigateOptions) => void;
};

const AppProviderContext = createContext<AppProviderState | undefined>(
  undefined,
);

export const AppProvider = ({ children, ...props }: AppProviderProps) => {
  const clearLastJoin = usePersistedStore((s) => s.clearLastJoin);

  useEffect(() => {
    const waitForHydration = async () => {
      const persist = usePersistedStore.persist;
      if (!persist.hasHydrated()) {
        await new Promise<void>((resolve) => {
          const unsubscribe = persist.onFinishHydration(() => {
            unsubscribe();
            resolve();
          });
        });
      }
    };

    const cleanupStaleServerGameinfo = async () => {
      await waitForHydration();

      const activeProfile = usePersistedStore.getState().getActiveProfile();
      const reverted = await invoke<boolean>("cleanup_stale_server_gameinfo", {
        activeProfileFolder: activeProfile?.folderName ?? null,
      });
      if (reverted) {
        clearLastJoin();
        logger.info("Reverted stale server gameinfo on app bootstrap");
      }
    };

    const resolveGamePath = async () => {
      await waitForHydration();

      const currentGamePath = usePersistedStore.getState().gamePath;
      if (currentGamePath) {
        try {
          await invoke<string>("set_game_path", { path: currentGamePath });
          return;
        } catch {
          usePersistedStore.getState().setGamePath("");
        }
      }
      const found = await invoke<string>("find_game_path");
      usePersistedStore.getState().setGamePath(found);
    };

    const resolveSteamPath = async () => {
      await waitForHydration();

      const {
        useCustomSteamPath,
        steamPath,
        setUseCustomSteamPath,
        setSteamPath,
      } = usePersistedStore.getState();

      if (!useCustomSteamPath || !steamPath) {
        return;
      }

      try {
        await invoke<string>("set_steam_path", { path: steamPath });
      } catch {
        setUseCustomSteamPath(false);
        setSteamPath("");
      }
    };

    const migrateSubmissionIdentities = async () => {
      const { pendingIdentityMigrations, completeIdentityMigrations } =
        usePersistedStore.getState();
      if (pendingIdentityMigrations.length === 0) {
        return;
      }

      await invoke("migrate_submission_identities", {
        migrations: pendingIdentityMigrations,
      });
      completeIdentityMigrations();
      logger
        .withMetadata({ count: pendingIdentityMigrations.length })
        .info("Completed persisted submission identity migration");
    };

    Promise.all([resolveGamePath(), resolveSteamPath()])
      .then(migrateSubmissionIdentities)
      .then(cleanupStaleServerGameinfo)
      .then(() => usePersistedStore.getState().restoreModsFromManifest())
      .then(notifyRemovedMods)
      .then(() => invoke("watch_addons_vpks"))
      .then(() => {
        const state = usePersistedStore.getState();
        return state.syncProfileEnabledMods(state.activeProfileId);
      })
      .catch((error) => {
        logger.withError(error).debug("App bootstrap initialization skipped");
      })
      .finally(markLibraryReady);
  }, []);

  // Cards need to navigate on click without subscribing to each route change.
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  useLayoutEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);
  const contextValue = useMemo<AppProviderState>(
    () => ({
      navigate: (path, options) => navigateRef.current(path, options),
    }),
    [],
  );

  return (
    <AppProviderContext.Provider {...props} value={contextValue}>
      {children}
    </AppProviderContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppProviderContext);
  if (context === undefined) {
    throw new RuntimeError("useApp must be used within an AppProvider");
  }
  return context;
};
