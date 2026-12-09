// oxlint-disable import/no-unassigned-import
import { QueryClientProvider } from "@tanstack/react-query";
import React, { type ReactNode, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import App from "./app";
import { useWardrobeAvailable } from "./components/wardrobe/use-wardrobe-available";
import { useExperimentalFeature } from "./hooks/use-experimental-feature";
import { useFeatureEnabled } from "./hooks/use-feature-enabled";
import { queryClient } from "./lib/client";
import type { OptionalFeature } from "./lib/features";
import Author from "./pages/author";
import Ritual from "./pages/ritual";
import Collection from "./pages/collection";
import Crosshairs from "./pages/crosshairs";
import Dashboard from "./pages/dashboard";
import Debug from "./pages/debug";
import { DebugViewer } from "./pages/debug-viewer";
import Contributors from "./pages/contributors";
import Downloads from "./pages/downloads";
import Modding from "./pages/modding";

import Mod from "./pages/mod";
import Performance from "./pages/performance";
import GetMods, { GetMaps } from "./pages/mods";
import MyMods from "./pages/my-mods";
import ExternalPluginPage from "./pages/external-plugin";
import PluginEntry from "./pages/plugin";
import ManagePlugins from "./pages/plugins-manage";
import Servers from "./pages/servers";
import ServerPicker from "./pages/server-picker";
import CustomSettings from "./pages/settings";
import Skins from "./pages/skins";
import SourcePage from "./pages/source";
import ModSources from "./pages/sources";
import Splash from "./pages/splash";
import Squads from "./pages/squads";
import Stats from "./pages/stats";
import StatsMatch from "./pages/stats-match";
import "flag-icons/css/flag-icons.min.css";
import "./index.css";
// After the app's styles, which its animations override.
import "./components/ritual/ritual.css";
import "./lib/i18n";
import { initializeApplication } from "./lib/application-bootstrap";

if (import.meta.env.VITE_DMM_E2E_HARNESS === "1") {
  await import("@wdio/tauri-plugin");
}

const application = await initializeApplication();

const MapsRouteGate = () => {
  const isEnabled = useExperimentalFeature("custom-maps");
  if (!isEnabled) {
    return <Navigate replace to='/mods' />;
  }
  return <GetMaps />;
};

const HeroSkinsRouteGate = () =>
  useWardrobeAvailable() ? <Skins /> : <Navigate replace to='/' />;

const FeatureRouteGate = ({
  feature,
  children,
}: {
  feature: OptionalFeature;
  children: ReactNode;
}) => {
  const isEnabled = useFeatureEnabled(feature);
  if (!isEnabled) {
    return <Navigate replace to='/' />;
  }
  return children;
};

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={<Splash />}>
        <BrowserRouter>
          <Routes>
            {import.meta.env.DEV && (
              <Route element={<DebugViewer />} path='/debug/viewer/:modId?' />
            )}
            <Route
              element={
                <App
                  runtime={application.runtime}
                  storage={application.storage}
                />
              }>
              <Route element={<Dashboard />} path='/' />
              <Route element={<MyMods />} path='/my-mods' />
              <Route element={<GetMods />} path='/mods' />
              <Route element={<ModSources />} path='/sources' />
              <Route element={<SourcePage />} path='/sources/:id' />

              <Route element={<MapsRouteGate />} path='/maps' />
              <Route element={<Mod />} path='/mods/:id' />
              <Route element={<Author />} path='/authors/:id' />
              <Route element={<Collection />} path='/collections/:id' />
              <Route element={<Downloads />} path='/downloads' />
              <Route
                element={
                  <FeatureRouteGate feature='server-browser'>
                    <Servers />
                  </FeatureRouteGate>
                }
                path='/servers'
              />
              <Route
                element={
                  <FeatureRouteGate feature='server-picker'>
                    <ServerPicker />
                  </FeatureRouteGate>
                }
                path='/server-picker'
              />
              <Route element={<CustomSettings />} path='/settings' />
              <Route element={<Squads />} path='/squads' />
              <Route element={<Contributors />} path='/contributors' />
              <Route
                element={<Navigate replace to='/debug' />}
                path='/developer'
              />
              <Route
                element={
                  <FeatureRouteGate feature='plugins'>
                    <ManagePlugins />
                  </FeatureRouteGate>
                }
                path='/plugins/manage'
              />
              <Route
                element={
                  <FeatureRouteGate feature='plugins'>
                    <PluginEntry />
                  </FeatureRouteGate>
                }
                path='/plugins/:id'
              />
              <Route
                element={
                  <FeatureRouteGate feature='plugins'>
                    <ExternalPluginPage />
                  </FeatureRouteGate>
                }
                path='/ext/:pluginId'
              />
              <Route element={<Debug />} path='/debug' />
              <Route
                element={
                  <FeatureRouteGate feature='crosshairs'>
                    <Crosshairs />
                  </FeatureRouteGate>
                }
                path='/crosshairs'
              />
              <Route element={<HeroSkinsRouteGate />} path='/skins' />
              <Route
                element={
                  <FeatureRouteGate feature='stats'>
                    <Ritual />
                  </FeatureRouteGate>
                }
                path='/ritual'
              />
              <Route
                element={
                  <FeatureRouteGate feature='stats'>
                    <Stats />
                  </FeatureRouteGate>
                }
                path='/stats'
              />
              <Route
                element={
                  <FeatureRouteGate feature='stats'>
                    <StatsMatch />
                  </FeatureRouteGate>
                }
                path='/stats/matches/:matchId'
              />
              <Route
                element={
                  <FeatureRouteGate feature='foundry'>
                    <Modding foundry />
                  </FeatureRouteGate>
                }
                path='/foundry'
              />
              <Route element={<Modding />} path='/modding' />
              <Route
                element={
                  <FeatureRouteGate feature='performance'>
                    <Performance />
                  </FeatureRouteGate>
                }
                path='/performance'
              />
              <Route
                element={<CustomSettings value='autoexec' />}
                path='/settings/autoexec'
              />
              <Route
                element={<CustomSettings value='experimental' />}
                path='/settings/experimental'
              />
            </Route>
          </Routes>
        </BrowserRouter>
      </Suspense>
    </QueryClientProvider>
  </React.StrictMode>,
);
