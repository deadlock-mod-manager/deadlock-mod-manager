import { invoke } from "@tauri-apps/api/core";

export type RuntimeServiceName =
  | "gamebanana"
  | "downloads"
  | "dmmApi"
  | "auth"
  | "deadlockApi"
  | "assets"
  | "steamNews"
  | "github"
  | "connectivity";

export type RuntimeServiceEndpoint = {
  service: RuntimeServiceName;
  origin: string;
};

export type RuntimeBootstrap = {
  mode: "production" | "e2e" | "devPeer";
  stateStorePath: string;
  appDataPath: string | null;
  endpoints: RuntimeServiceEndpoint[];
  integrations: {
    updater: "disabled" | "fixture";
    steamDiscovery: "fixture";
    gameLaunch: "record";
    presence: "disabled";
    ingestion: "disabled";
    matchSync: "disabled";
  } | null;
  stateFileRecovery: {
    reason: string;
    folder: string;
    backupPath: string | null;
  } | null;
  features: {
    matchSync: boolean;
    plugins: boolean;
  };
  startedSilently: boolean;
};

let runtimeBootstrapPromise: Promise<RuntimeBootstrap> | null = null;
let runtimeBootstrap: RuntimeBootstrap | null = null;

export const getRuntimeBootstrap = (): Promise<RuntimeBootstrap> => {
  runtimeBootstrapPromise ??= invoke<RuntimeBootstrap>(
    "get_runtime_bootstrap",
  ).then((bootstrap) => {
    runtimeBootstrap = bootstrap;
    return bootstrap;
  });
  return runtimeBootstrapPromise;
};

export const initializeRuntimeBootstrap = async (): Promise<RuntimeBootstrap> =>
  await getRuntimeBootstrap();

// Whether this build was compiled with match sync. Builds without it have none of its
// commands, so nothing may call them.
export const isMatchSyncBuilt = (): boolean =>
  runtimeBootstrap?.features.matchSync ?? false;

export const isPluginsBuilt = (): boolean =>
  runtimeBootstrap?.features.plugins ?? false;

export const startedSilently = (): boolean =>
  runtimeBootstrap?.startedSilently ?? false;

export const runtimeServiceOrigin = (
  service: RuntimeServiceName,
  fallback: string,
): string =>
  runtimeBootstrap?.endpoints.find((endpoint) => endpoint.service === service)
    ?.origin ?? fallback;

export const getRuntimeServiceOrigin = (
  bootstrap: RuntimeBootstrap,
  service: RuntimeServiceName,
): string | undefined =>
  bootstrap.endpoints.find((endpoint) => endpoint.service === service)?.origin;

export const resolveStorePath = async (fileName: string): Promise<string> => {
  const bootstrap = await getRuntimeBootstrap();
  if (bootstrap.mode === "production" || bootstrap.appDataPath === null) {
    return fileName;
  }
  const separator = bootstrap.appDataPath.includes("\\") ? "\\" : "/";
  return bootstrap.appDataPath + separator + fileName;
};
