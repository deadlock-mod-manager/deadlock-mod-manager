import { ProviderError } from "@deadlock-mods/common";
import type { Logger } from "@deadlock-mods/logging";
import { z } from "zod";
import type { GitHubReleasesService } from "./github-releases";

// Kaspersky flags desktop processes that poll GitHub release downloads
// (NetTool.GitHubGetRepo.HTTP.C&C), so the app checks for updates through the
// API. Installers still download straight from GitHub, once per update.
const RELEASES_URL =
  "https://github.com/deadlock-mod-manager/deadlock-mod-manager/releases";

const MANIFEST_TTL = 5 * 60 * 1000;
const UPSTREAM_TIMEOUT = 10 * 1000;

export const UPDATE_CHANNELS = ["stable", "nightly"] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];
export const UPDATE_MANIFESTS = [
  "latest.json",
  "latest-cef.json",
  "latest-macos.json",
] as const;
export type UpdateManifestName = (typeof UPDATE_MANIFESTS)[number];

const CHANNEL_PATHS = {
  stable: "latest/download",
  nightly: "download/nightly",
} satisfies Record<UpdateChannel, string>;

const UpdateManifestSchema = z
  .object({
    version: z.string(),
    platforms: z.record(
      z.string(),
      z.object({ signature: z.string(), url: z.string() }).passthrough(),
    ),
  })
  .passthrough();
const StableManifestSchema = UpdateManifestSchema.extend({
  version: z.string().regex(/^v?\d+\.\d+\.\d+$/),
});
type UpdateManifest = z.infer<typeof UpdateManifestSchema>;

interface CacheEntry {
  manifest: UpdateManifest;
  timestamp: number;
}

export class DesktopUpdatesService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<UpdateManifest>>();

  constructor(
    private readonly logger: Logger,
    private readonly releases: Pick<
      GitHubReleasesService,
      "latestStableMacTag"
    >,
  ) {}

  async getManifest(
    channel: UpdateChannel,
    name: UpdateManifestName,
  ): Promise<UpdateManifest> {
    const key = `${channel}/${name}`;
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.timestamp < MANIFEST_TTL) {
      return cached.manifest;
    }

    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const request = this.fetchManifest(channel, name).finally(() =>
      this.inFlight.delete(key),
    );
    this.inFlight.set(key, request);
    return request;
  }

  private async fetchManifest(
    channel: UpdateChannel,
    name: UpdateManifestName,
  ): Promise<UpdateManifest> {
    const key = `${channel}/${name}`;
    try {
      const signal = AbortSignal.timeout(UPSTREAM_TIMEOUT);
      let response = await fetch(
        `${RELEASES_URL}/${CHANNEL_PATHS[channel]}/${name}`,
        { signal },
      );
      // Stable can publish before the Mac runner finishes. Nightly replaces its old tag.
      if (
        response.status === 404 &&
        channel === "stable" &&
        name === "latest-macos.json"
      ) {
        const tag = await this.releases.latestStableMacTag();
        if (tag) {
          response = await fetch(
            `${RELEASES_URL}/download/${encodeURIComponent(tag)}/${name}`,
            { signal },
          );
        }
      }
      if (!response.ok) {
        throw new ProviderError(
          `GitHub responded with status ${response.status}`,
        );
      }
      const schema =
        channel === "stable" && name === "latest.json"
          ? StableManifestSchema
          : UpdateManifestSchema;
      const manifest = schema.parse(await response.json());
      this.cache.set(key, { manifest, timestamp: Date.now() });
      return manifest;
    } catch (error) {
      const stale = this.cache.get(key);
      this.logger
        .withMetadata({ channel, name, servedStale: Boolean(stale) })
        .withError(error)
        .warn("Failed to fetch updater manifest from GitHub");
      if (stale) return stale.manifest;
      throw error;
    }
  }
}
