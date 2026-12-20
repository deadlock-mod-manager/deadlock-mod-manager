import type { Window } from "@tauri-apps/api/window";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type React from "react";
import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { getOsType, isMacOS } from "@/lib/utils";

interface TauriAppWindowContextType {
  appWindow: Window | null;
  isWindowMaximized: boolean;
  isWindowFullscreen: boolean;
  minimizeWindow: () => Promise<void>;
  maximizeWindow: () => Promise<void>;
  fullscreenWindow: () => Promise<void>;
  closeWindow: () => Promise<void>;
}

const TauriAppWindowContext = createContext<TauriAppWindowContextType>({
  appWindow: null,
  isWindowMaximized: false,
  isWindowFullscreen: false,
  minimizeWindow: () => Promise.resolve(),
  maximizeWindow: () => Promise.resolve(),
  fullscreenWindow: () => Promise.resolve(),
  closeWindow: () => Promise.resolve(),
});

interface TauriAppWindowProviderProps {
  children: React.ReactNode;
}

export const TauriAppWindowProvider: React.FC<TauriAppWindowProviderProps> = ({
  children,
}) => {
  const [appWindow, setAppWindow] = useState<Window | null>(null);
  const [isWindowMaximized, setIsWindowMaximized] = useState(false);
  const [isWindowFullscreen, setIsWindowFullscreen] = useState(false);

  useEffect(() => {
    if (globalThis.window !== undefined) {
      setAppWindow(getCurrentWindow());
    }
  }, []);

  const updateWindowState = useCallback(async () => {
    if (appWindow) {
      const [maximized, fullscreen] = await Promise.all([
        appWindow.isMaximized(),
        appWindow.isFullscreen(),
      ]);
      setIsWindowMaximized(maximized);
      setIsWindowFullscreen(fullscreen);
    }
  }, [appWindow]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    getOsType().then((osname) => {
      if (cancelled || isMacOS(osname)) return;

      updateWindowState();

      if (appWindow) {
        appWindow
          .onResized(() => {
            updateWindowState();
          })
          .then((unlistenFn) => {
            if (cancelled) {
              unlistenFn();
            } else {
              unlisten = unlistenFn;
            }
          });
      }
    });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [appWindow, updateWindowState]);

  const minimizeWindow = useCallback(async () => {
    if (appWindow) {
      await appWindow.minimize();
    }
  }, [appWindow]);

  const maximizeWindow = useCallback(async () => {
    if (appWindow) {
      await appWindow.toggleMaximize();
    }
  }, [appWindow]);

  const fullscreenWindow = useCallback(async () => {
    if (appWindow) {
      const fullscreen = await appWindow.isFullscreen();
      if (fullscreen) {
        await appWindow.setFullscreen(false);
      } else {
        await appWindow.setFullscreen(true);
      }
    }
  }, [appWindow]);

  const closeWindow = useCallback(async () => {
    if (appWindow) {
      await appWindow.close();
    }
  }, [appWindow]);

  const contextValue = useMemo(
    () => ({
      appWindow,
      isWindowMaximized,
      isWindowFullscreen,
      minimizeWindow,
      maximizeWindow,
      fullscreenWindow,
      closeWindow,
    }),
    [
      appWindow,
      isWindowMaximized,
      isWindowFullscreen,
      minimizeWindow,
      maximizeWindow,
      fullscreenWindow,
      closeWindow,
    ],
  );

  return (
    <TauriAppWindowContext.Provider value={contextValue}>
      {children}
    </TauriAppWindowContext.Provider>
  );
};

export default TauriAppWindowContext;
