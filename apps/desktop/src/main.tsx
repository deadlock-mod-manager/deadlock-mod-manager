// oxlint-disable import/no-unassigned-import
import { QueryClientProvider } from "@tanstack/react-query";
import React, { lazy, type ReactNode, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import App from "./app";
import { useWardrobeAvailable } from "./components/wardrobe/use-wardrobe-available";
import { useExperimentalFeature } from "./hooks/use-experimental-feature";
import { useFeatureEnabled } from "./hooks/use-feature-enabled";
import { queryClient } from "./lib/client";
import type { OptionalFeature } from "./lib/features";
import Dashboard from "./pages/dashboard";
import Downloads from "./pages/downloads";
import { ModPages } from "./pages/mod-pages";
import { GetMaps } from "./pages/mods";
import Splash from "./pages/splash";
import "flag-icons/css/flag-icons.min.css";
import "./index.css";
import "./lib/i18n";
import { initializeApplication } from "./lib/application-bootstrap";

const Author = lazy(() => import("./pages/author"));
const Collection = lazy(() => import("./pages/collection"));
const Crosshairs = lazy(() => import("./pages/crosshairs"));
const Debug = lazy(() => import("./pages/debug"));
const Experimental = lazy(() => import("./pages/experimental"));
const DebugViewer = lazy(() =>
  import("./pages/debug-viewer").then((module) => ({
    default: module.DebugViewer,
  })),
);
const Contributors = lazy(() => import("./pages/contributors"));
const Modding = lazy(() => import("./pages/modding"));
const Mod = lazy(() => import("./pages/mod"));
const Performance = lazy(() => import("./pages/performance"));
const ExternalPluginPage = lazy(() => import("./pages/external-plugin"));
const PluginEntry = lazy(() => import("./pages/plugin"));
const ManagePlugins = lazy(() => import("./pages/plugins-manage"));
const Servers = lazy(() => import("./pages/servers"));
const ServerPicker = lazy(() => import("./pages/server-picker"));
const CustomSettings = lazy(() => import("./pages/settings"));
const Skins = lazy(() => import("./pages/skins"));
const SourcePage = lazy(() => import("./pages/source"));
const ModSources = lazy(() => import("./pages/sources"));
const Squads = lazy(() => import("./pages/squads"));
const Stats = lazy(() => import("./pages/stats"));
const StatsMatch = lazy(() => import("./pages/stats-match"));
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
              <Route element={<ModPages page='library' />} path='/my-mods' />
              <Route element={<ModPages page='store' />} path='/mods' />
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
              <Route element={<Experimental />} path='/experimental' />
            </Route>
          </Routes>
        </BrowserRouter>
      </Suspense>
    </QueryClientProvider>
  </React.StrictMode>,
);
