import type { ClientOptions } from "@tauri-apps/plugin-http";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "./store";

const logger = createLogger("http");

type TauriFetchParams = Parameters<typeof tauriFetch>;

const getRequestMethod = (
  input: TauriFetchParams[0],
  init: TauriFetchParams[1],
): string => {
  if (init?.method) return init.method.toUpperCase();
  if (input instanceof Request) return input.method.toUpperCase();
  return "GET";
};

const getProxyOptions = (): ClientOptions["proxy"] => {
  const { proxyConfig } = usePersistedStore.getState();
  if (!proxyConfig.enabled || !proxyConfig.host || proxyConfig.port <= 0) {
    return undefined;
  }

  const proxyUrl = `${proxyConfig.protocol}://${proxyConfig.host}:${proxyConfig.port}`;
  return {
    all: {
      url: proxyUrl,
      basicAuth:
        proxyConfig.authEnabled && proxyConfig.username
          ? {
              username: proxyConfig.username,
              password: proxyConfig.password,
            }
          : undefined,
      noProxy: proxyConfig.noProxy || undefined,
    },
  };
};

export const fetch: typeof tauriFetch = async (input, init) => {
  const startTime = performance.now();

  const proxy = getProxyOptions();
  const mergedInit = proxy ? { ...init, proxy } : init;

  const response = await tauriFetch(input, mergedInit);

  const url = URL.parse(input instanceof Request ? input.url : input);
  const log = logger.withMetadata({
    method: getRequestMethod(input, init),
    operation: url && url.origin + url.pathname,
    status: response.status,
    durationMs: Math.round(performance.now() - startTime),
  });

  if (response.ok) {
    log.debug("HTTP response");
  } else {
    log.warn("HTTP request failed");
  }

  return response;
};
