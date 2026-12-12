import type { SourceDirectoryEntry } from "@deadlock-mods/database";
import { parsePublicHttpsUrl } from "@deadlock-mods/common/public-network";
import { err, ok, Result } from "neverthrow";
import type {
  RawBuilderDescriptor,
  RawDescriptor,
  SourceArtifact,
  SourceInstallation,
  SourceListing,
  SourceRelease,
} from "./documents";
import { SourceLoadError } from "./errors";
import type {
  SourceOrigins,
  NormalizedDescriptor,
  NormalizedBuilder,
} from "@/types/source-directory";

/*
 * Mirrors `native_sources/validation.rs` so the directory only lists sources
 * the desktop can enroll. Keep the two in step.
 */

const MAX_DESCRIPTION_BYTES = 2048;
const MAX_DESCRIPTION_CHARS = 300;
const CONTROL_CHARACTER = /\p{Cc}/u;
const RFC3339 =
  /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/;
const RASTER_SUFFIXES = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico"];
const ARTIFACT_FORMATS = new Set(["zip", "rar", "7z", "vpk"]);
const UNSAFE_FILENAME_CHARACTERS = /[/\\:<>"|?*]/;
const RESERVED_WINDOWS_STEM = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/;
const HEX = /^[0-9a-fA-F]+$/;

const invalid = (reason: string) => err(new SourceLoadError(reason));

const failIf = (
  failed: boolean,
  reason: string,
): Result<void, SourceLoadError> => (failed ? invalid(reason) : ok(undefined));

const byteLength = (value: string) => Buffer.byteLength(value, "utf8");

const validateId = (value: string) =>
  failIf(
    value.length === 0 ||
      byteLength(value) > 256 ||
      CONTROL_CHARACTER.test(value),
    "IDs must contain 1–256 characters without control characters",
  );

const validateText = (value: string, maxBytes: number) =>
  failIf(
    value.length === 0 || byteLength(value) > maxBytes || value.includes("\0"),
    "Required text is empty or exceeds its safety limit",
  );

export const resolveSourceUrl = (
  base: URL,
  value: string,
  origins: string[],
): Result<URL, SourceLoadError> =>
  parsePublicHttpsUrl(value, base)
    .mapErr(SourceLoadError.fromPublicNetwork)
    .andThen((url) =>
      origins.includes(url.origin)
        ? ok(url)
        : invalid(
            `${url.href} is not on an origin the descriptor declares for this operation`,
          ),
    );

export const matchesDirectoryIdentity = (
  entry: Pick<SourceDirectoryEntry, "kind" | "sourceId">,
  descriptor: NormalizedDescriptor | NormalizedBuilder,
): boolean => {
  if (!entry.sourceId) return true;
  if ("catalog" in descriptor) return entry.kind === "catalog";
  return entry.kind === "builder" && descriptor.sourceId === entry.sourceId;
};

export const validateBuilderDescriptor = (
  raw: RawBuilderDescriptor,
  url: URL,
): Result<NormalizedBuilder, SourceLoadError> => {
  if (
    url.href.length > 2048 ||
    url.href.includes("?") ||
    url.href.includes("#") ||
    raw.id === "deadlockforge" ||
    ["https://deadlockforge.net", "https://www.deadlockforge.net"].includes(
      url.origin,
    )
  ) {
    return invalid("Reserved builder identity or invalid descriptor URL");
  }
  const sameOrigin = (value: string) =>
    byteLength(value) > 2048
      ? invalid("Builder URL too long")
      : resolveSourceUrl(url, value, [url.origin]);
  const image = (value: string) =>
    sameOrigin(value).andThen((resource) =>
      /\.(?:png|jpe?g|gif|webp)$/i.test(resource.pathname)
        ? ok(resource.href)
        : invalid("Builder images must be PNG, JPEG, GIF, or WebP"),
    );
  return Result.combine([
    sameOrigin(raw.homepage),
    raw.iconUrl ? image(raw.iconUrl) : ok(null),
    Result.combine(raw.previewImageUrls.map(image)),
  ]).map(([homepage, iconUrl, previewImageUrls]) => ({
    sourceId: raw.id,
    name: raw.name,
    description: raw.description ?? null,
    homepageUrl: homepage.href,
    iconUrl,
    previewImageUrls,
  }));
};

const normalizeOrigins = (
  origins: string[],
): Result<string[], SourceLoadError> => {
  if (origins.length > 16) {
    return invalid("A source may declare at most 16 origins per operation");
  }
  return Result.combine(
    origins.map((origin) =>
      parsePublicHttpsUrl(origin)
        .mapErr(SourceLoadError.fromPublicNetwork)
        .andThen((url) =>
          url.pathname !== "/" || url.search
            ? invalid("Network origins must not contain paths or query strings")
            : ok(url.origin),
        ),
    ),
  ).map((normalized) => [...new Set(normalized)].sort());
};

const normalizeNetworkOrigins = (
  origins: RawDescriptor["networkOrigins"],
): Result<SourceOrigins, SourceLoadError> =>
  Result.combine([
    normalizeOrigins(origins.api),
    normalizeOrigins(origins.downloads),
    normalizeOrigins(origins.media),
  ]).andThen(([api, downloads, media]) =>
    api.length === 0 || downloads.length === 0
      ? invalid("API and download origins are required")
      : ok({ api, downloads, media }),
  );

const validateDescription = (description: string | null | undefined) => {
  const text = description?.trim();
  return failIf(
    Boolean(
      text && (byteLength(text) > MAX_DESCRIPTION_BYTES || text.includes("\0")),
    ),
    "Source description must be plain text of at most 2 KiB",
  );
};

/** Plain text on one line, clamped; the directory shows it as a short summary. */
export const clampDescription = (value: string | null | undefined) => {
  const text = value
    ?.replace(/\p{Cc}+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  const characters = Array.from(text);
  return characters.length > MAX_DESCRIPTION_CHARS
    ? `${characters
        .slice(0, MAX_DESCRIPTION_CHARS - 1)
        .join("")
        .trimEnd()}…`
    : text;
};

const normalizeCatalog = (
  catalog: RawDescriptor["catalog"],
  url: URL,
  apiOrigins: string[],
): Result<NormalizedDescriptor["catalog"], SourceLoadError> => {
  if (catalog.kind === "static") {
    return resolveSourceUrl(url, catalog.indexUrl, apiOrigins).map(
      (indexUrl) => ({ kind: "static", indexUrl: indexUrl.href }),
    );
  }
  const { listUrl, detailUrlTemplate } = catalog;
  const templates = [
    detailUrlTemplate,
    catalog.releaseUrlTemplate,
    catalog.releaseHistoryUrlTemplate,
  ].flatMap((template) =>
    template
      ? [
          resolveSourceUrl(
            url,
            template
              .replaceAll("{listingId}", "example")
              .replaceAll("{releaseId}", "example"),
            apiOrigins,
          ),
        ]
      : [],
  );
  return Result.combine(templates)
    .andThen(() => resolveSourceUrl(url, listUrl, apiOrigins))
    .map((list) => ({
      kind: "api",
      listUrl: list.href,
      detailUrlTemplate: detailUrlTemplate
        ? new URL(detailUrlTemplate, url).href
        : null,
    }));
};

const normalizeIcon = (
  iconUrl: string | null | undefined,
  url: URL,
  mediaOrigins: string[],
): Result<string | null, SourceLoadError> => {
  if (!iconUrl) return ok(null);
  return resolveSourceUrl(url, iconUrl, mediaOrigins).andThen((icon) => {
    const path = icon.pathname.toLowerCase();
    return RASTER_SUFFIXES.some((suffix) => path.endsWith(suffix))
      ? ok(icon.href)
      : invalid(
          "Source icon must be a raster image (PNG, JPEG, WebP, GIF or ICO)",
        );
  });
};

export const validateDescriptor = (
  descriptor: RawDescriptor,
  url: URL,
): Result<NormalizedDescriptor, SourceLoadError> => {
  if (
    descriptor.format !== "dmm-source" ||
    descriptor.protocolVersion !== "1.0" ||
    descriptor.gameId !== "deadlock"
  ) {
    return invalid(
      "Unsupported format, protocol version or game (expected dmm-source 1.0 / deadlock)",
    );
  }
  const search = descriptor.capabilities?.search;
  return validateId(descriptor.sourceId)
    .andThen(() => validateText(descriptor.name, 256))
    .andThen(() => validateDescription(descriptor.description))
    .andThen(() => normalizeNetworkOrigins(descriptor.networkOrigins))
    .andThen((networkOrigins) =>
      Result.combine([
        normalizeCatalog(descriptor.catalog, url, networkOrigins.api),
        failIf(
          Boolean(search && !["local", "server", "none"].includes(search)),
          "Unsupported search capability",
        ),
        normalizeIcon(descriptor.iconUrl, url, networkOrigins.media),
        descriptor.homepageUrl
          ? parsePublicHttpsUrl(descriptor.homepageUrl, url)
              .mapErr(SourceLoadError.fromPublicNetwork)
              .map(({ href }) => href)
          : ok(null),
      ]).map(([catalog, , iconUrl, homepageUrl]) => ({
        sourceId: descriptor.sourceId,
        name: descriptor.name,
        description: clampDescription(descriptor.description),
        iconUrl,
        homepageUrl,
        catalog,
        networkOrigins,
      })),
    );
};

/** Validated templates are stored joined to their base URL, which percent-encodes the braces. */
export const expandListingTemplate = (template: string, listingId: string) => {
  const id = encodeURIComponent(listingId);
  return template
    .replaceAll("%7BlistingId%7D", id)
    .replaceAll("{listingId}", id);
};

const isRfc3339 = (value: string) =>
  RFC3339.test(value) && !Number.isNaN(Date.parse(value));

export const normalizeListing = (
  listing: SourceListing,
  base: URL,
  origins: SourceOrigins,
): Result<SourceListing, SourceLoadError> => {
  const apiUrl = (
    value: string | null | undefined,
  ): Result<string | null | undefined, SourceLoadError> =>
    value
      ? resolveSourceUrl(base, value, origins.api).map(({ href }) => href)
      : ok(value);
  return validateId(listing.id)
    .andThen(() =>
      listing.availability === "removed"
        ? ok(undefined)
        : validateText(listing.title, 1024),
    )
    .andThen(() =>
      failIf(
        Boolean(
          (listing.description &&
            byteLength(listing.description) > 512 * 1024) ||
          (listing.author && byteLength(listing.author) > 1024) ||
          listing.tags.length > 100 ||
          listing.images.length > 32,
        ),
        `Listing "${listing.id}" metadata exceeds its safety limits`,
      ),
    )
    .andThen(() =>
      failIf(
        Boolean(listing.updatedAt && !isRfc3339(listing.updatedAt)),
        `Listing "${listing.id}" updatedAt must be an RFC 3339 timestamp`,
      ),
    )
    .andThen(() =>
      Result.combine([
        apiUrl(listing.detailUrl),
        apiUrl(listing.releaseUrl),
        apiUrl(listing.releaseHistoryUrl),
        Result.combine(
          listing.images.map((image) =>
            resolveSourceUrl(base, image, origins.media).map(
              ({ href }) => href,
            ),
          ),
        ),
        listing.homepageUrl
          ? parsePublicHttpsUrl(listing.homepageUrl, base)
              .mapErr(SourceLoadError.fromPublicNetwork)
              .map(({ href }) => href)
          : ok(listing.homepageUrl),
        listing.release
          ? validateRelease(listing.release, base, origins)
          : ok(listing.release),
      ]),
    )
    .map(
      ([
        detailUrl,
        releaseUrl,
        releaseHistoryUrl,
        images,
        homepageUrl,
        release,
      ]) => ({
        ...listing,
        detailUrl,
        releaseUrl,
        releaseHistoryUrl,
        images,
        homepageUrl,
        release,
      }),
    );
};

const validateArtifactFilename = (filename: string, format: string) =>
  failIf(
    filename.length === 0 ||
      byteLength(filename) > 255 ||
      UNSAFE_FILENAME_CHARACTERS.test(filename) ||
      CONTROL_CHARACTER.test(filename) ||
      filename === "." ||
      filename === ".." ||
      filename.endsWith(".") ||
      filename.endsWith(" "),
    "Artifact filename must be a safe basename",
  )
    .andThen(() =>
      failIf(
        RESERVED_WINDOWS_STEM.test(filename.split(".")[0].toUpperCase()),
        "Artifact filename is reserved on Windows",
      ),
    )
    .andThen(() =>
      failIf(
        !ARTIFACT_FORMATS.has(format) || !filename.endsWith(`.${format}`),
        "Native artifact format must be vpk, zip, rar, or 7z with a matching lowercase extension",
      ),
    );

const isHexDigest = (value: string | null | undefined, length: number) =>
  value == null || (value.length === length && HEX.test(value));

const resolveArtifactDownload = (
  { url, resolverUrl }: SourceArtifact["download"],
  base: URL,
  origins: SourceOrigins,
): Result<SourceArtifact["download"], SourceLoadError> => {
  if (url && !resolverUrl) {
    return resolveSourceUrl(base, url, origins.downloads).map(({ href }) => ({
      url: href,
    }));
  }
  if (resolverUrl && !url) {
    return resolveSourceUrl(base, resolverUrl, origins.api).map(({ href }) => ({
      resolverUrl: href,
    }));
  }
  return invalid("An artifact needs exactly one download URL or resolver URL");
};

const validateHashes = (hashes: SourceArtifact["hashes"]) =>
  hashes
    ? failIf(
        !isHexDigest(hashes.sha256, 64) || !isHexDigest(hashes.md5, 32),
        "Invalid artifact hash",
      ).andThen(() =>
        failIf(
          hashes.sha256 == null && hashes.md5 == null,
          "An empty hashes object does not verify content",
        ),
      )
    : ok(undefined);

const validateArtifacts = (
  artifacts: SourceArtifact[],
  base: URL,
  origins: SourceOrigins,
): Result<SourceArtifact[], SourceLoadError> => {
  const artifactIds = new Set<string>();
  const filenames = new Set<string>();
  const validated: SourceArtifact[] = [];
  for (const artifact of artifacts) {
    const filename = artifact.filename.toLowerCase();
    const unique = validateId(artifact.id).andThen(() =>
      failIf(
        artifactIds.has(artifact.id) || filenames.has(filename),
        "Artifact IDs and filenames must be unique within a release",
      ),
    );
    if (unique.isErr()) return err(unique.error);
    artifactIds.add(artifact.id);
    filenames.add(filename);

    const download = validateArtifactFilename(
      artifact.filename,
      artifact.format,
    )
      .andThen(() => resolveArtifactDownload(artifact.download, base, origins))
      .andThen((resolved) =>
        validateHashes(artifact.hashes).map(() => resolved),
      );
    if (download.isErr()) return err(download.error);
    validated.push({ ...artifact, download: download.value });
  }
  return ok(validated);
};

export const validateRelease = (
  release: SourceRelease,
  base: URL,
  origins: SourceOrigins,
): Result<SourceRelease, SourceLoadError> =>
  validateId(release.id)
    .andThen(() => validateId(release.contentRevision))
    .andThen(() =>
      failIf(
        Boolean(release.changelog && byteLength(release.changelog) > 64 * 1024),
        "Release changelog exceeds its 64 KiB safety limit",
      ),
    )
    .andThen(() =>
      failIf(
        Boolean(release.publishedAt && !isRfc3339(release.publishedAt)),
        "Release publishedAt must be an RFC 3339 timestamp",
      ),
    )
    .andThen(() =>
      failIf(
        release.artifacts.length === 0 || release.artifacts.length > 100,
        "A release must contain between 1 and 100 artifacts",
      ),
    )
    .andThen(() => validateArtifacts(release.artifacts, base, origins))
    .andThen((artifacts) =>
      validateInstallation(
        release.installation,
        new Set(artifacts.map(({ id }) => id)),
      ).map(() => ({ ...release, artifacts })),
    );

const isSafeVpkPath = (path: string) =>
  path.length > 0 &&
  path.length <= 4096 &&
  !path.includes("\\") &&
  !path.includes(":") &&
  !CONTROL_CHARACTER.test(path) &&
  path.split("/").every((part) => part && part !== "." && part !== "..") &&
  path.toLowerCase().endsWith(".vpk");

const validateInstallation = (
  installation: SourceInstallation,
  artifactIds: Set<string>,
): Result<void, SourceLoadError> => {
  const { mode, components, requiredComponents, choiceGroups } = installation;
  if (mode === "manual") {
    return failIf(
      components.length > 0 ||
        requiredComponents.length > 0 ||
        choiceGroups.length > 0,
      "Manual installation cannot also declare component choices",
    );
  }
  if (
    mode !== "components" ||
    components.length === 0 ||
    components.length > 500 ||
    choiceGroups.length > 100
  ) {
    return invalid("Unsupported or unbounded installation plan");
  }
  const componentIds = new Set<string>();
  for (const component of components) {
    const identity = validateId(component.id).andThen(() =>
      validateText(component.label, 1024),
    );
    if (identity.isErr()) return identity;
    if (
      componentIds.has(component.id) ||
      component.files.length === 0 ||
      component.files.length > 500
    ) {
      return invalid(
        "Components need unique IDs and bounded, nonempty file sets",
      );
    }
    componentIds.add(component.id);
    for (const file of component.files) {
      if (!artifactIds.has(file.artifactId) || !isSafeVpkPath(file.path)) {
        return invalid(
          "Component files must reference artifacts and exact safe VPK paths",
        );
      }
    }
  }
  const assigned = new Set<string>();
  const claim = (id: string) => {
    if (!componentIds.has(id) || assigned.has(id)) return false;
    assigned.add(id);
    return true;
  };
  for (const id of requiredComponents) {
    if (!claim(id)) return invalid("Required component is missing or repeated");
  }
  const groupIds = new Set<string>();
  for (const group of choiceGroups) {
    const groupId = validateId(group.id);
    if (groupId.isErr()) return groupId;
    if (
      groupIds.has(group.id) ||
      group.minSelections > group.maxSelections ||
      group.maxSelections > group.componentIds.length
    ) {
      return invalid("Choice group IDs or selection bounds are invalid");
    }
    groupIds.add(group.id);
    const members = new Set<string>();
    for (const id of group.componentIds) {
      if (members.has(id) || !claim(id)) {
        return invalid(
          "A component must belong to exactly one required set or choice group",
        );
      }
      members.add(id);
    }
    const defaults = new Set(group.defaultComponentIds);
    if (
      defaults.size !== group.defaultComponentIds.length ||
      defaults.size < group.minSelections ||
      defaults.size > group.maxSelections ||
      [...defaults].some((id) => !members.has(id))
    ) {
      return invalid(
        "Choice group defaults do not satisfy its selection rules",
      );
    }
  }
  return failIf(
    assigned.size !== componentIds.size,
    "Every component must belong to the required set or one choice group",
  );
};
